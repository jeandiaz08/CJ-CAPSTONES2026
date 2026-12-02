// Punto de entrada del Orders Service: API REST/WS, webhooks y Worker
// (validación automática + consumidor de Redis Streams) en el mismo proceso
// (DA-06). Órdenes NUNCA llama al Core (DA-12): verifica el token de Keycloak
// con sus claves públicas y lee Clientes/Productos directo de PostgreSQL.
package main

import (
	"context"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	ordershttp "github.com/nexuswst/orders-service/internal/adapters/inbound/http"
	"github.com/nexuswst/orders-service/internal/adapters/inbound/webhooks"
	"github.com/nexuswst/orders-service/internal/adapters/outbound/channels"
	"github.com/nexuswst/orders-service/internal/adapters/outbound/courier"
	"github.com/nexuswst/orders-service/internal/adapters/outbound/mailer"
	"github.com/nexuswst/orders-service/internal/adapters/outbound/postgres"
	"github.com/nexuswst/orders-service/internal/adapters/outbound/redisbus"
	"github.com/nexuswst/orders-service/internal/adapters/outbound/storage"
	"github.com/nexuswst/orders-service/internal/adapters/outbound/wms"
	"github.com/nexuswst/orders-service/internal/application"
	"github.com/nexuswst/orders-service/internal/platform/auth"
	"github.com/nexuswst/orders-service/internal/platform/cache"
	"github.com/nexuswst/orders-service/internal/platform/config"
	"github.com/nexuswst/orders-service/internal/platform/database"
	"github.com/nexuswst/orders-service/internal/platform/httpserver"
	"github.com/nexuswst/orders-service/internal/ports"
	"github.com/nexuswst/orders-service/internal/shared/httpx"
	"github.com/nexuswst/orders-service/internal/shared/tenant"
	"github.com/nexuswst/orders-service/internal/workers"
)

func main() {
	healthcheck := flag.Bool("healthcheck", false, "chequeo de salud para Docker")
	flag.Parse()
	if *healthcheck {
		os.Exit(httpserver.Healthcheck(envOr("HTTP_PORT", "8081")))
	}

	cfg, err := config.Load()
	if err != nil {
		slog.Error("configuración", "err", err)
		os.Exit(1)
	}
	log := newLogger(cfg)
	ctx := context.Background()

	db, err := database.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Error("postgres", "err", err)
		os.Exit(1)
	}
	defer db.Close()

	rdb, err := cache.Connect(ctx, cfg.RedisAddr, cfg.RedisPassword)
	if err != nil {
		log.Error("redis", "err", err)
		os.Exit(1)
	}
	defer rdb.Close()

	// Token de Keycloak verificado localmente; perfil leído de PostgreSQL en
	// cada petición (sin llamar al Core: DA-12). Órdenes no crea perfiles.
	jwks := auth.NewJWKS(cfg.JWKSURL(), log)
	go jwks.Warmup(ctx)
	verifier := auth.Verifier{Keys: jwks, Issuer: cfg.KeycloakIssuer, Audience: cfg.KeycloakAudience, Leeway: 30 * time.Second}
	profiles := tenant.PGProfiles{DB: db}
	requireAuth := tenant.Middleware(verifier, profiles, nil)

	// ---- Composición --------------------------------------------------------
	files, err := storage.NewLocal(envOr("ATTACHMENTS_DIR", "/data/attachments"))
	if err != nil {
		log.Error("almacenamiento de adjuntos", "err", err)
		os.Exit(1)
	}
	secrets, err := application.NewSecretBox(os.Getenv("INTEGRATIONS_KEY"))
	if err != nil {
		// Sin clave no se pueden crear ni verificar integraciones; el resto funciona.
		log.Warn("integraciones deshabilitadas", "err", err)
	}
	labelPending, _ := strconv.Atoi(envOr("COURIER_SIM_LABEL_PENDING", "1"))
	// Reintento de etiquetas «cada N minutos» (H-16-T06): p. ej. 5m, 10m. Vacío o inválido = 5m.
	labelEvery, err := time.ParseDuration(envOr("LABEL_RETRY_EVERY", "5m"))
	if err != nil || labelEvery < 30*time.Second {
		log.Warn("LABEL_RETRY_EVERY inválido (mínimo 30s); se usa 5m", "valor", os.Getenv("LABEL_RETRY_EVERY"))
		labelEvery = 5 * time.Minute
	}
	simCourier := courier.NewSimulated(labelPending) // [SIMULADO] hasta habilitar cada courier/canal (PV-08)

	// ---- Integraciones reales (API Mock de Ismael, 10-11-2026) ----------------
	// INTEGRATION_MOCK_URL sirve de URL para todos; cada proveedor puede tener la suya.
	mockURL := os.Getenv("INTEGRATION_MOCK_URL")
	pollers := channels.New(channels.Config{
		ShopifyURL:        envOr("SHOPIFY_API_URL", mockURL),
		ShopifyAPIVersion: envOr("SHOPIFY_API_VERSION", "2026-10"),
		MercadoLibreURL:   envOr("MERCADOLIBRE_API_URL", mockURL),
	})
	channelEvery, err := time.ParseDuration(envOr("CHANNEL_SYNC_EVERY", "5m"))
	if err != nil || channelEvery < 30*time.Second {
		log.Warn("CHANNEL_SYNC_EVERY inválido (mínimo 30s); se usa 5m", "valor", os.Getenv("CHANNEL_SYNC_EVERY"))
		channelEvery = 5 * time.Minute
	}
	couriers := courier.NewRouter(simCourier)
	bx := courier.NewBlueExpress(courier.BlueExpressConfig{
		BaseURL: envOr("BLUEXPRESS_API_URL", mockURL), AccessToken: os.Getenv("BLUEXPRESS_ACCESS_TOKEN"),
		APIKey: os.Getenv("BLUEXPRESS_API_KEY"), ClientAccount: os.Getenv("BLUEXPRESS_CLIENT_ACCOUNT"),
		CompanyID: atoiOr("BLUEXPRESS_COMPANY_ID", 0), UserName: os.Getenv("BLUEXPRESS_USER_NAME"),
		PickupAddress: os.Getenv("BLUEXPRESS_PICKUP_ADDRESS"), PickupStateID: atoiOr("BLUEXPRESS_PICKUP_STATE_ID", 13),
		PickupDistrictID: os.Getenv("BLUEXPRESS_PICKUP_DISTRICT_ID"), PickupAgencyID: os.Getenv("BLUEXPRESS_PICKUP_AGENCY_ID"),
		PickupContact: envOr("BLUEXPRESS_PICKUP_CONTACT", "Bodega WeStorage"), PickupEmail: os.Getenv("BLUEXPRESS_PICKUP_EMAIL"),
		PickupPhone:       os.Getenv("BLUEXPRESS_PICKUP_PHONE"),
		Districts:         courier.ParseDistricts(os.Getenv("BLUEXPRESS_DISTRICTS")),
		DropoffDistrictID: os.Getenv("BLUEXPRESS_DROPOFF_DISTRICT_ID"), DropoffAgencyID: os.Getenv("BLUEXPRESS_DROPOFF_AGENCY_ID"),
	})
	if bx.Configured() {
		couriers.Use("blueexpress", bx)
		log.Info("Blue Express por API habilitado")
	}
	var wmsGateway ports.WMSGateway = wms.NewSimulated(log)
	invas := wms.NewInvas(wms.InvasConfig{BaseURL: envOr("INVAS_BASE_URL", mockURL), User: os.Getenv("INVAS_USER"),
		Password: os.Getenv("INVAS_PASSWORD"), Site: os.Getenv("INVAS_SITE")}, wmsGateway, log)
	if invas.Configured() {
		wmsGateway = invas // carga de OS real; stock, olas y preparación siguen simulados
		log.Info("Invas por API habilitado (carga de OS)")
	}
	svc := application.NewService(application.Deps{
		Orders:        postgres.NewRepository(db),
		Rules:         postgres.NewRuleRepository(db),
		Fulfillment:   postgres.NewFulfillmentRepository(db),
		Integrations:  postgres.NewIntegrationRepository(db),
		Notifications: postgres.NewNotificationRepository(db),
		Catalog:       postgres.NewCatalogReader(db),
		Notifier:      redisbus.NewNotifier(rdb, log),
		Mailer: mailer.New(mailer.Config{Host: os.Getenv("SMTP_HOST"), Port: envOr("SMTP_PORT", "25"),
			From: envOr("SMTP_FROM", "no-reply@westorage.cl"), User: os.Getenv("SMTP_USER"),
			Password: os.Getenv("SMTP_PASSWORD"), StartTLS: os.Getenv("SMTP_STARTTLS") == "true"}, log),
		Files:    files,
		WMS:      wmsGateway,
		Couriers: couriers,
		Channels: simCourier, // detalle de los webhooks de Mercado Libre: [SIMULADO]
		Pollers:  pollers,
		Secrets:  secrets,
		Log:      log,
		DevMode:  cfg.IsDevelopment(),

		LabelRetryEvery:  labelEvery,
		ChannelSyncEvery: channelEvery,
	})
	validator := application.NewValidator(svc)
	rules := application.NewRulesEngine(svc)
	picking := application.NewPickingSync(svc)
	labels := application.NewLabelRetry(svc)
	channelSync := application.NewChannelSync(svc)
	claims := application.NewClaimSweeper(svc)

	// ---- Worker (forma parte de Órdenes) --------------------------------------
	wcfg := config.LoadWorker()
	bgCtx, stopBg := context.WithCancel(context.Background())
	var bg sync.WaitGroup
	bg.Add(8)
	go func() { defer bg.Done(); workers.RunValidationLoop(bgCtx, validator, 2*time.Second) }()
	go func() {
		defer bg.Done()
		workers.RunEvery(bgCtx, 5*time.Second, func(c context.Context) {
			if _, err := rules.RunOnce(c); err != nil {
				log.Warn("motor de reglas de ola", "err", err)
			}
		})
	}()
	go func() { defer bg.Done(); workers.RunEvery(bgCtx, 10*time.Second, picking.RunOnce) }()
	go func() { defer bg.Done(); workers.RunEvery(bgCtx, 10*time.Second, labels.RunOnce) }()
	// Órdenes «En empaque» de usuarios deshabilitados vuelven a la bandeja (H-02 criterio 2).
	go func() { defer bg.Done(); workers.RunEvery(bgCtx, 10*time.Second, claims.RunOnce) }()
	// Consulta de canales con token (Shopify, Mercado Libre): revisa cada 30 s cuáles vencieron.
	go func() { defer bg.Done(); workers.RunEvery(bgCtx, 30*time.Second, channelSync.RunOnce) }()
	go func() {
		defer bg.Done()
		workers.NewOutboxRelay(db, rdb, wcfg.Stream, wcfg.Batch, log).Run(bgCtx)
	}()
	go func() {
		defer bg.Done()
		workers.NewConsumer(db, rdb, svc, wcfg, log).Run(bgCtx)
	}()

	// ---- HTTP ---------------------------------------------------------------
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok", "service": cfg.ServiceName})
	})
	mux.HandleFunc("GET /ready", func(w http.ResponseWriter, r *http.Request) {
		c, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		status, code := map[string]string{"postgres": "ok", "redis": "ok"}, http.StatusOK
		if err := db.Ping(c); err != nil {
			status["postgres"], code = "down", http.StatusServiceUnavailable
		}
		if err := rdb.Ping(c).Err(); err != nil {
			status["redis"], code = "down", http.StatusServiceUnavailable // Órdenes necesita Streams
		}
		httpx.JSON(w, code, status)
	})

	origins := strings.Split(envOr("WS_ALLOWED_ORIGINS", envOr("APP_DOMAIN", "localhost")), ",")
	ordershttp.NewHandler(svc, rdb, profiles, log, origins).Register(mux, requireAuth)
	ordershttp.NewHistoryHandler(application.NewRegistry(postgres.NewRegistry(db)), application.NewActivity(postgres.NewActivity(db)), log).Register(mux, requireAuth) // Registro histórico y de acciones (Tarea 06, Jean)
	webhooks.NewHandler(svc, log).Register(mux)

	handler := httpserver.Chain(mux,
		httpserver.RequestID,
		httpserver.Recoverer(log),
		httpserver.Logger(log),
	)

	err = httpserver.Run(":"+cfg.HTTPPort, handler, log, func(context.Context) {
		// Primero se deja de tomar trabajos y se espera el trabajo en curso.
		stopBg()
		bg.Wait()
	})
	if err != nil {
		log.Error("servidor", "err", err)
		os.Exit(1)
	}
}

func newLogger(cfg config.Config) *slog.Logger {
	level := slog.LevelInfo
	if cfg.LogLevel == "debug" {
		level = slog.LevelDebug
	}
	var h slog.Handler = slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: level})
	if cfg.IsDevelopment() {
		h = slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: level})
	}
	return slog.New(h).With("service", cfg.ServiceName)
}

func atoiOr(k string, d int) int {
	if v, err := strconv.Atoi(os.Getenv(k)); err == nil {
		return v
	}
	return d
}

func envOr(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
