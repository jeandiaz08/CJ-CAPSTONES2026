package workers

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"

	"github.com/redis/go-redis/v9"

	"github.com/nexuswst/orders-service/internal/application"
)

// QA-07 IC-01: el consumidor solo confirma (XACK) cuando el resultado quedó guardado.

type fakeJobs struct {
	done                 bool
	attempts             int
	stateErr, persistErr error
	completed            int
	retried, failed      int
}

func (f *fakeJobs) State(context.Context, string) (bool, int, error) {
	return f.done, f.attempts, f.stateErr
}
func (f *fakeJobs) Complete(context.Context, string) error {
	f.completed++
	return f.persistErr
}
func (f *fakeJobs) Retry(context.Context, string, int, string) error {
	f.retried++
	return f.persistErr
}
func (f *fakeJobs) Fail(context.Context, string, int, string) error {
	f.failed++
	return f.persistErr
}

func newTestConsumer(jobs *fakeJobs, execErr error) (*Consumer, *int, *int) {
	acks, runs := 0, 0
	c := &Consumer{log: slog.New(slog.NewTextHandler(io.Discard, nil)), jobs: jobs}
	c.exec = func(context.Context, string, int64, map[string]any) error { runs++; return execErr }
	c.ackFn = func(context.Context, string) { acks++ }
	return c, &acks, &runs
}

func msg(payload string) redis.XMessage {
	return redis.XMessage{ID: "1-0", Values: map[string]any{
		"job_id": "j1", "type": application.JobProcessWebhook, "order_id": "0", "payload": payload}}
}

func TestConsumerHandle(t *testing.T) {
	ctx := context.Background()
	dbDown := errors.New("conexión rechazada")
	cases := []struct {
		name                        string
		jobs                        fakeJobs
		execErr                     error
		payload                     string
		wantAck, wantRuns           int
		wantDone, wantRetry, wantKO int
	}{
		{name: "éxito: guarda y confirma", payload: `{"inbox_id":1}`, wantAck: 1, wantRuns: 1, wantDone: 1},
		{name: "trabajo inexistente: confirma sin ejecutar", jobs: fakeJobs{stateErr: errJobNotFound}, wantAck: 1},
		{name: "base caída al leer: NO confirma (antes se perdía)", jobs: fakeJobs{stateErr: dbDown}},
		{name: "ya completado: confirma sin ejecutar", jobs: fakeJobs{done: true}, wantAck: 1},
		{name: "base caída al guardar el éxito: NO confirma (antes se perdía)", jobs: fakeJobs{persistErr: dbDown}, wantRuns: 1, wantDone: 1},
		{name: "falla con intentos: registra y no confirma", execErr: errors.New("Invas 500"), wantRuns: 1, wantRetry: 1},
		{name: "último intento: marca fallido y confirma", jobs: fakeJobs{attempts: maxAttempts - 1}, execErr: errors.New("Invas 500"), wantAck: 1, wantRuns: 1, wantKO: 1},
		{name: "último intento sin poder guardarlo: NO confirma", jobs: fakeJobs{attempts: maxAttempts - 1, persistErr: dbDown}, execErr: errors.New("Invas 500"), wantRuns: 1, wantKO: 1},
		{name: "payload ilegible: no ejecuta y reintenta", payload: `{roto`, wantRetry: 1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			jobs := tc.jobs
			c, acks, runs := newTestConsumer(&jobs, tc.execErr)
			c.handle(ctx, msg(tc.payload))
			if *acks != tc.wantAck || *runs != tc.wantRuns || jobs.completed != tc.wantDone || jobs.retried != tc.wantRetry || jobs.failed != tc.wantKO {
				t.Fatalf("ack=%d ejecuciones=%d completado=%d reintento=%d fallido=%d; se esperaba %d/%d/%d/%d/%d",
					*acks, *runs, jobs.completed, jobs.retried, jobs.failed, tc.wantAck, tc.wantRuns, tc.wantDone, tc.wantRetry, tc.wantKO)
			}
		})
	}
}
