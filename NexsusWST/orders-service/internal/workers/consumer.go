package workers

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/nexuswst/orders-service/internal/application"
	"github.com/nexuswst/orders-service/internal/domain"
	"github.com/nexuswst/orders-service/internal/platform/config"
)

const (
	maxAttempts  = 5
	reclaimAfter = 60 * time.Second // mensajes sin confirmar se reintentan tras este tiempo
)

// Consumer lee de un grupo de Redis Streams y ejecuta los trabajos.
// Regla: procesar -> persistir resultado -> recién entonces XACK. Si no se pudo
// leer ni guardar el estado del trabajo (base caída), NO se confirma: el mensaje
// queda pendiente y XAUTOCLAIM lo retoma (QA-07 IC-01).
type Consumer struct {
	rdb  *redis.Client
	svc  *application.Service
	cfg  config.Worker
	log  *slog.Logger
	jobs jobStore
	// exec y ackFn existen para probar handle sin Redis ni servicios reales.
	exec  func(ctx context.Context, typ string, orderID int64, payload map[string]any) error
	ackFn func(ctx context.Context, id string)
}

func NewConsumer(db *pgxpool.Pool, rdb *redis.Client, svc *application.Service, cfg config.Worker, log *slog.Logger) *Consumer {
	c := &Consumer{rdb: rdb, svc: svc, cfg: cfg, log: log.With("component", "consumer"), jobs: pgJobStore{db: db}}
	c.exec, c.ackFn = c.execute, c.xack
	return c
}

// errJobNotFound: el mensaje apunta a un trabajo que no existe en job_outbox.
var errJobNotFound = errors.New("trabajo inexistente")

// jobStore - estado de los trabajos en job_outbox.
type jobStore interface {
	State(ctx context.Context, id string) (done bool, attempts int, err error)
	Complete(ctx context.Context, id string) error
	Retry(ctx context.Context, id string, attempts int, lastErr string) error
	Fail(ctx context.Context, id string, attempts int, lastErr string) error
}

type pgJobStore struct{ db *pgxpool.Pool }

func (s pgJobStore) State(ctx context.Context, id string) (bool, int, error) {
	var done bool
	var attempts int
	err := s.db.QueryRow(ctx, `SELECT completed_at IS NOT NULL OR failed_at IS NOT NULL, attempts FROM job_outbox WHERE id=$1`, id).Scan(&done, &attempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, 0, errJobNotFound
	}
	return done, attempts, err
}

func (s pgJobStore) Complete(ctx context.Context, id string) error {
	return s.exec(ctx, `UPDATE job_outbox SET completed_at=now(), attempts=attempts+1 WHERE id=$1`, id)
}

func (s pgJobStore) Retry(ctx context.Context, id string, attempts int, lastErr string) error {
	return s.exec(ctx, `UPDATE job_outbox SET attempts=$2, last_error=$3 WHERE id=$1`, id, attempts, lastErr)
}

func (s pgJobStore) Fail(ctx context.Context, id string, attempts int, lastErr string) error {
	return s.exec(ctx, `UPDATE job_outbox SET failed_at=now(), attempts=$2, last_error=$3 WHERE id=$1`, id, attempts, lastErr)
}

func (s pgJobStore) exec(ctx context.Context, sql string, args ...any) error {
	tag, err := s.db.Exec(ctx, sql, args...)
	if err == nil && tag.RowsAffected() == 0 {
		return errJobNotFound
	}
	return err
}

func (c *Consumer) Run(ctx context.Context) {
	err := c.rdb.XGroupCreateMkStream(ctx, c.cfg.Stream, c.cfg.Group, "0").Err()
	if err != nil && !strings.Contains(err.Error(), "BUSYGROUP") {
		c.log.Error("no se pudo crear el grupo de consumidores", "err", err)
		return
	}

	msgs := make(chan redis.XMessage)
	var wg sync.WaitGroup
	for i := 0; i < c.cfg.Concurrency; i++ { // concurrencia limitada
		wg.Add(1)
		go func() {
			defer wg.Done()
			for m := range msgs {
				c.handle(context.WithoutCancel(ctx), m) // termina el trabajo en curso al apagar
			}
		}()
	}
	defer func() { close(msgs); wg.Wait(); c.log.Info("consumidor detenido") }()

	c.log.Info("consumidor iniciado", "stream", c.cfg.Stream, "group", c.cfg.Group, "consumer", c.cfg.Consumer)
	for ctx.Err() == nil {
		// 1) Recuperar mensajes de consumidores caídos / reintentos
		claimed, _, err := c.rdb.XAutoClaim(ctx, &redis.XAutoClaimArgs{
			Stream: c.cfg.Stream, Group: c.cfg.Group, Consumer: c.cfg.Consumer,
			MinIdle: reclaimAfter, Start: "0-0", Count: 10,
		}).Result()
		if err == nil {
			for _, m := range claimed {
				select {
				case msgs <- m:
				case <-ctx.Done():
					return
				}
			}
		}
		// 2) Leer mensajes nuevos (bloquea hasta 5s)
		res, err := c.rdb.XReadGroup(ctx, &redis.XReadGroupArgs{
			Group: c.cfg.Group, Consumer: c.cfg.Consumer,
			Streams: []string{c.cfg.Stream, ">"}, Count: 10, Block: 5 * time.Second,
		}).Result()
		if errors.Is(err, redis.Nil) || ctx.Err() != nil {
			continue
		}
		if err != nil {
			c.log.Warn("XREADGROUP", "err", err)
			time.Sleep(2 * time.Second)
			continue
		}
		for _, s := range res {
			for _, m := range s.Messages {
				select {
				case msgs <- m:
				case <-ctx.Done():
					return
				}
			}
		}
	}
}

func (c *Consumer) handle(ctx context.Context, m redis.XMessage) {
	jobID, _ := m.Values["job_id"].(string)
	typ, _ := m.Values["type"].(string)
	orderID, _ := strconv.ParseInt(str(m.Values["order_id"]), 10, 64)
	log := c.log.With("job_id", jobID, "type", typ, "order_id", orderID)

	// Idempotencia: si ya se completó (mensaje repetido), solo se confirma.
	done, attempts, err := c.jobs.State(ctx, jobID)
	switch {
	case errors.Is(err, errJobNotFound):
		log.Warn("trabajo desconocido; se confirma para no bloquear")
		c.ackFn(ctx, m.ID)
		return
	case err != nil:
		log.Error("no se pudo leer el trabajo; queda pendiente para reintentar", "err", err)
		return
	case done:
		c.ackFn(ctx, m.ID)
		return
	}

	var payload map[string]any
	if raw := str(m.Values["payload"]); raw != "" {
		if jerr := json.Unmarshal([]byte(raw), &payload); jerr != nil {
			err = errors.New("payload ilegible: " + jerr.Error())
		}
	}
	if err == nil {
		err = c.exec(ctx, typ, orderID, payload)
	}

	if err == nil {
		if perr := c.jobs.Complete(ctx, jobID); perr != nil {
			log.Error("trabajo hecho pero sin registrar; queda pendiente para reintentar", "err", perr)
			return // sin XACK: al repetirse, el trabajo es idempotente
		}
		c.ackFn(ctx, m.ID)
		log.Info("trabajo completado")
		return
	}

	attempts++
	if attempts >= maxAttempts {
		// Agotado: la orden pasa a Incidencia con reejecución autorizada (DAS §5.4)
		if perr := c.jobs.Fail(ctx, jobID, attempts, err.Error()); perr != nil {
			log.Error("no se pudo registrar el fallo; queda pendiente", "err", perr, "job_err", err)
			return
		}
		if orderID > 0 && typ == application.JobAssignWave {
			c.toIncident(ctx, orderID, "Invas no pudo asignar la ola tras "+strconv.Itoa(attempts)+" intentos: "+err.Error()+". Usa «Reintentar» al resolver.")
		}
		c.ackFn(ctx, m.ID)
		log.Error("trabajo fallido definitivamente", "err", err, "attempts", attempts)
		return
	}
	if perr := c.jobs.Retry(ctx, jobID, attempts, err.Error()); perr != nil {
		log.Error("no se pudo registrar el reintento", "err", perr)
	}
	log.Warn("trabajo falló; se reintentará", "err", err, "attempts", attempts)
	// Sin XACK: queda pendiente y XAUTOCLAIM lo retoma tras reclaimAfter.
}

// execute corre el trabajo según su tipo.
func (c *Consumer) execute(ctx context.Context, typ string, orderID int64, payload map[string]any) error {
	switch typ {
	case application.JobAssignWave:
		return c.assignWave(ctx, orderID, str(payload["wave_id"]))
	case application.JobProcessWebhook:
		inboxID, _ := payload["inbox_id"].(float64)
		return c.svc.ProcessInbox(ctx, int64(inboxID))
	default:
		return errors.New("tipo de trabajo no soportado")
	}
}

func (c *Consumer) assignWave(ctx context.Context, orderID int64, waveID string) error {
	o, err := c.svc.Orders.Get(ctx, nil, orderID)
	if err != nil {
		return err
	}
	if o.Status != domain.StatusValidated || o.WaveID != waveID {
		return nil // ya avanzó, se canceló o cambió de ola: nada que hacer
	}
	ref, err := c.svc.WMS.AssignToWave(ctx, o, waveID)
	if err != nil {
		return err
	}
	o, err = c.svc.Orders.CompleteWaveAssignment(ctx, orderID, ref)
	if err == nil {
		c.svc.Notifier.OrderChanged(ctx, o)
	}
	return err
}

// toIncident: agotados los reintentos, la orden pasa a Incidencia (vuelve al
// estado previo al resolverse, con reejecución autorizada).
func (c *Consumer) toIncident(ctx context.Context, orderID int64, reason string) {
	c.svc.SystemIncident(ctx, orderID, domain.IncidentInvas, reason, "system:worker")
}

func (c *Consumer) xack(ctx context.Context, id string) {
	if err := c.rdb.XAck(ctx, c.cfg.Stream, c.cfg.Group, id).Err(); err != nil {
		c.log.Warn("XACK", "err", err, "msg_id", id)
	}
}

func str(v any) string { s, _ := v.(string); return s }
