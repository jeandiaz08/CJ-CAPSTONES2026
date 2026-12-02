package application

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"path"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/nexuswst/orders-service/internal/domain"
	"github.com/nexuswst/orders-service/internal/ports"
	"github.com/nexuswst/orders-service/internal/shared/tenant"
)

func canPack(id tenant.Identity) bool {
	return id.HasRole(tenant.RoleAdmin, tenant.RoleJefeOps, tenant.RoleEmpaque)
}

// ---------------------------------------------------------------------------
// Preparación: Invas confirma el avance (H-12 T02)
// ---------------------------------------------------------------------------

// PickingSync consulta a Invas las órdenes «En preparación» y registra las
// que ya están Preparadas (actor Invas). No infiere picking por otras señales.
type PickingSync struct{ svc *Service }

func NewPickingSync(svc *Service) *PickingSync { return &PickingSync{svc: svc} }

func (p *PickingSync) RunOnce(ctx context.Context) {
	s := p.svc
	orders, err := s.Orders.OrdersInStatus(ctx, domain.StatusPicking, 50)
	if err != nil {
		return
	}
	for _, o := range orders {
		done, err := s.WMS.PickingDone(ctx, o)
		if err != nil || !done {
			continue
		}
		from, err := o.Apply(domain.EvPickConfirmed)
		if err != nil {
			continue
		}
		if _, err := s.move(ctx, o, from, domain.EvPickConfirmed, "system:invas", "Invas confirmó la preparación", ports.TransitionOpts{}); err != nil {
			s.Log.Warn("no se pudo registrar la preparación", "order_id", o.ID, "err", err)
		}
	}
}

// ---------------------------------------------------------------------------
// Empaque (CU-04)
// ---------------------------------------------------------------------------

// PackingQueue - órdenes Preparadas y las que el usuario tiene «En empaque».
// Las tomadas por usuarios deshabilitados vuelven a la bandeja.
func (s *Service) PackingQueue(ctx context.Context, id tenant.Identity, scope []int64) ([]domain.Order, error) {
	if !canPack(id) {
		return nil, domain.ErrForbidden
	}
	// Las órdenes de usuarios deshabilitados solo las ven quienes pueden soltarlas.
	return s.Fulfillment.PackingQueue(ctx, scope, id.UserID, id.HasRole(tenant.RoleAdmin, tenant.RoleJefeOps))
}

// ClaimSweeper devuelve a la bandeja («Preparada») las órdenes «En empaque» tomadas por
// usuarios que hoy están deshabilitados (H-02 criterio 2). Core solo marca el perfil inactivo;
// Órdenes lo lee (DA-12) y registra la devolución en el historial. Usa la misma transición que
// «Devolver a la bandeja» con control de versión: si alguien la tomó antes, se omite.
type ClaimSweeper struct{ svc *Service }

func NewClaimSweeper(svc *Service) *ClaimSweeper { return &ClaimSweeper{svc: svc} }

func (c *ClaimSweeper) RunOnce(ctx context.Context) {
	s := c.svc
	orders, err := s.Fulfillment.PackingClaimsOfInactiveUsers(ctx, 50)
	if err != nil {
		s.Log.Warn("no se pudieron revisar las tomas de usuarios deshabilitados", "err", err)
		return
	}
	for _, o := range orders {
		if o.ClaimedBy == nil {
			continue
		}
		reason := fmt.Sprintf("Vuelve a la bandeja: la tenía tomada el usuario #%d, hoy deshabilitado", *o.ClaimedBy)
		from, err := o.Apply(domain.EvReleasePacking)
		if err != nil {
			continue
		}
		o.ClaimedBy, o.ClaimedAt = nil, nil
		if _, err := s.move(ctx, o, from, domain.EvReleasePacking, "system:worker", reason, ports.TransitionOpts{}); err != nil && !errors.Is(err, domain.ErrConflict) {
			s.Log.Warn("no se pudo devolver la orden a la bandeja", "order_id", o.ID, "err", err)
		}
	}
}

// TakeForPacking - Empaque toma la orden (pasa a «En empaque»). Si dos
// personas la toman a la vez, la segunda recibe un conflicto.
func (s *Service) TakeForPacking(ctx context.Context, id tenant.Identity, scope []int64, orderID int64) (domain.Order, error) {
	if !canPack(id) {
		return domain.Order{}, domain.ErrForbidden
	}
	o, err := s.Orders.Get(ctx, scope, orderID)
	if err != nil {
		return domain.Order{}, err
	}
	uid, now := id.UserID, time.Now()
	switch {
	case o.Status == domain.StatusPacking && o.ClaimedBy != nil && *o.ClaimedBy == uid:
		return o, nil
	case o.Status == domain.StatusPacking && o.ClaimedByName == "":
		// La tomó un usuario hoy deshabilitado: se reasigna (H-02 escenario 2).
		o.ClaimedBy, o.ClaimedAt = &uid, &now
		return s.move(ctx, o, domain.StatusPacking, "take_over", id.Actor(), "Toma la orden de un usuario deshabilitado", ports.TransitionOpts{})
	case o.Status == domain.StatusPacking:
		return domain.Order{}, fail(domain.ErrConflict, "La orden ya la tomó %s.", o.ClaimedByName)
	}
	from, err := o.Apply(domain.EvStartPacking)
	if err != nil {
		return domain.Order{}, fail(domain.ErrInvalidTransition, "Solo se pueden tomar órdenes Preparadas (esta está «%s»).", domain.Labels[o.Status])
	}
	o.ClaimedBy, o.ClaimedAt = &uid, &now
	out, err := s.move(ctx, o, from, domain.EvStartPacking, id.Actor(), "", ports.TransitionOpts{})
	if errors.Is(err, domain.ErrConflict) {
		return domain.Order{}, fail(domain.ErrConflict, "Otra persona tomó la orden recién.")
	}
	return out, err
}

func (s *Service) ReleasePacking(ctx context.Context, id tenant.Identity, scope []int64, orderID int64, reason string) (domain.Order, error) {
	if !canPack(id) {
		return domain.Order{}, domain.ErrForbidden
	}
	o, err := s.Orders.Get(ctx, scope, orderID)
	if err != nil {
		return domain.Order{}, err
	}
	if o.ClaimedBy != nil && *o.ClaimedBy != id.UserID && !id.HasRole(tenant.RoleAdmin, tenant.RoleJefeOps) {
		return domain.Order{}, fail(domain.ErrForbidden, "Solo quien tomó la orden (o el Jefe) puede devolverla.")
	}
	from, err := o.Apply(domain.EvReleasePacking)
	if err != nil {
		return domain.Order{}, err
	}
	o.ClaimedBy, o.ClaimedAt = nil, nil
	return s.move(ctx, o, from, domain.EvReleasePacking, id.Actor(), reason, ports.TransitionOpts{})
}

func (s *Service) mustHoldPacking(id tenant.Identity, o domain.Order) error {
	if o.Status != domain.StatusPacking {
		if o.Status == domain.StatusReadyPickup {
			return fail(domain.ErrConflict, "La orden ya fue confirmada como Lista para retiro.")
		}
		return fail(domain.ErrInvalidTransition, "La orden no está «En empaque».")
	}
	if o.ClaimedBy == nil || *o.ClaimedBy != id.UserID {
		if !id.HasRole(tenant.RoleAdmin, tenant.RoleJefeOps) {
			return fail(domain.ErrConflict, "La orden la tiene tomada otra persona.")
		}
	}
	return nil
}

// SetPackages registra (reemplaza) los bultos de la orden en empaque.
func (s *Service) SetPackages(ctx context.Context, id tenant.Identity, scope []int64, orderID int64, p []domain.Package) ([]domain.Package, error) {
	if !canPack(id) {
		return nil, domain.ErrForbidden
	}
	o, err := s.Orders.Get(ctx, scope, orderID)
	if err != nil {
		return nil, err
	}
	if err := s.mustHoldPacking(id, o); err != nil {
		return nil, err
	}
	if errs := domain.ValidatePackages(p); errs != nil {
		return nil, errs
	}
	return s.Fulfillment.ReplacePackages(ctx, o.ID, p, id.Actor(), id.UserID)
}

type PackResult struct {
	Order         domain.Order `json:"order"`
	Discrepancies []string     `json:"discrepancies"`
}

// ConfirmPacking - Empaque verificó productos y cantidades. Si no coincide, la
// orden pasa a Incidencia (no se despacha parcialmente). Si el courier no
// admite esa cantidad de bultos, se bloquea y pasa a Incidencia (CU-04).
func (s *Service) ConfirmPacking(ctx context.Context, id tenant.Identity, scope []int64, orderID int64, counted []domain.Item, version int) (PackResult, error) {
	if !canPack(id) {
		return PackResult{}, domain.ErrForbidden
	}
	o, err := s.Orders.Get(ctx, scope, orderID)
	if err != nil {
		return PackResult{}, err
	}
	if version != 0 && version != o.Version {
		return PackResult{}, fail(domain.ErrConflict, "La orden cambió mientras la verificabas (quizá otra persona ya la confirmó). Recarga.")
	}
	if err := s.mustHoldPacking(id, o); err != nil {
		return PackResult{}, err
	}
	if d := domain.PackingDiscrepancies(o.Items, counted); len(d) > 0 {
		from, _ := o.Incident(domain.IncidentPacking)
		o.ClaimedBy, o.ClaimedAt = nil, nil
		out, err := s.move(ctx, o, from, domain.EvIncident, id.Actor(), "Diferencia en empaque: "+strings.Join(d, "; "), ports.TransitionOpts{})
		return PackResult{Order: out, Discrepancies: d}, err
	}
	pk, err := s.Fulfillment.Packages(ctx, o.ID)
	if err != nil {
		return PackResult{}, err
	}
	if len(pk) == 0 {
		return PackResult{}, domain.ValidationErrors{{Field: "packages", Message: "Registra los bultos antes de confirmar"}}
	}
	cs, err := s.Rules.CourierSettings(ctx, o.Courier)
	if err != nil {
		return PackResult{}, err
	}
	if cs.MaxPackages != nil && len(pk) > *cs.MaxPackages {
		from, _ := o.Incident(domain.IncidentCourierPackage)
		o.ClaimedBy, o.ClaimedAt = nil, nil
		out, err := s.move(ctx, o, from, domain.EvIncident, id.Actor(),
			fmt.Sprintf("El courier %s admite %d bulto(s) y la orden tiene %d. Cambia el courier o divide el envío.", o.Courier, *cs.MaxPackages, len(pk)),
			ports.TransitionOpts{})
		return PackResult{Order: out}, err
	}
	from, err := o.Apply(domain.EvPacked)
	if err != nil {
		return PackResult{}, err
	}
	o.ClaimedBy, o.ClaimedAt = nil, nil
	out, err := s.move(ctx, o, from, domain.EvPacked, id.Actor(), fmt.Sprintf("%d bulto(s) verificados", len(pk)), ports.TransitionOpts{})
	if errors.Is(err, domain.ErrConflict) {
		return PackResult{}, fail(domain.ErrConflict, "La orden ya fue confirmada por otra persona.")
	}
	if err == nil {
		s.requestLabelAfterPacking(ctx, o, id.Actor())
	}
	return PackResult{Order: out, Discrepancies: []string{}}, err
}

// ---------------------------------------------------------------------------
// Documentos (RF-09, H-05 escenario 3)
// ---------------------------------------------------------------------------

const MaxDocumentBytes = 10 << 20 // 10 MB

var allowedDocs = map[string]string{ // tipo detectado -> extensión permitida
	"application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg", "text/xml": ".xml",
}

var docKinds = []string{"factura", "boleta", "guia_despacho", "etiqueta", "otro"}

// AddDocument valida tipo REAL (por contenido, no por extensión) y tamaño.
func (s *Service) AddDocument(ctx context.Context, id tenant.Identity, scope []int64, orderID int64, kind, filename string, r io.Reader) (ports.Document, error) {
	if !id.HasRole(tenant.RoleAdmin, tenant.RoleJefeOps, tenant.RoleCliente, tenant.RoleEmpaque) {
		return ports.Document{}, domain.ErrForbidden
	}
	o, err := s.Orders.Get(ctx, scope, orderID)
	if err != nil {
		return ports.Document{}, err
	}
	if o.Status == domain.StatusCancelled {
		return ports.Document{}, fail(domain.ErrInvalidTransition, "La orden está Cancelada.")
	}
	if kind == "" {
		kind = "otro"
	}
	ok := false
	for _, k := range docKinds {
		ok = ok || k == kind
	}
	if !ok {
		return ports.Document{}, fail(domain.ErrInvalid, "Tipo de documento desconocido.")
	}
	data, err := io.ReadAll(io.LimitReader(r, MaxDocumentBytes+1))
	if err != nil {
		return ports.Document{}, err
	}
	if len(data) == 0 {
		return ports.Document{}, fail(domain.ErrInvalid, "El archivo está vacío.")
	}
	if len(data) > MaxDocumentBytes {
		return ports.Document{}, fail(domain.ErrInvalid, "El archivo supera el máximo de 10 MB.")
	}
	ctype := detectDocType(data, filename)
	ext, allowed := allowedDocs[ctype]
	if !allowed {
		return ports.Document{}, fail(domain.ErrInvalid, "Tipo de archivo no permitido. Se aceptan PDF, PNG, JPG y XML.")
	}
	sum := sha256.Sum256(data)
	key := fmt.Sprintf("%d/%d/%s%s", o.CompanyID, o.ID, NewID(), ext)
	if _, err := s.Files.Put(ctx, key, bytes.NewReader(data)); err != nil {
		return ports.Document{}, err
	}
	name := sanitizeFilename(filename, ext)
	doc, err := s.Fulfillment.AddDocument(ctx, ports.Document{OrderID: o.ID, CompanyID: o.CompanyID, Kind: kind,
		Filename: name, ContentType: ctype, SizeBytes: int64(len(data)), SHA256: hex.EncodeToString(sum[:]),
		StorageKey: key, UploadedBy: id.Actor()})
	if err == nil {
		_ = s.Orders.AddEvent(ctx, o.ID, "document", "attach", id.Actor(), fmt.Sprintf("%s: %s", kind, name))
	}
	return doc, err
}

func detectDocType(data []byte, filename string) string {
	ct := http.DetectContentType(data)
	if i := strings.Index(ct, ";"); i > 0 {
		ct = ct[:i]
	}
	if ct == "text/xml" || (ct == "text/plain" && strings.EqualFold(path.Ext(filename), ".xml") &&
		bytes.HasPrefix(bytes.TrimSpace(data), []byte("<"))) {
		return "text/xml"
	}
	return ct
}

func sanitizeFilename(name, ext string) string {
	name = path.Base(strings.ReplaceAll(name, "\\", "/"))
	var b strings.Builder
	for _, r := range name {
		if r == '/' || r < 32 || r == '"' {
			continue
		}
		b.WriteRune(r)
	}
	out := strings.TrimSpace(b.String())
	if out == "" || out == "." {
		out = "documento" + ext
	}
	if len(out) > 120 {
		out = out[:120]
	}
	return out
}

// OpenDocument entrega el archivo SOLO si la orden pertenece al alcance (RF-03).
func (s *Service) OpenDocument(ctx context.Context, scope []int64, orderID, docID int64) (ports.Document, io.ReadCloser, error) {
	if _, err := s.Orders.Get(ctx, scope, orderID); err != nil {
		return ports.Document{}, nil, err
	}
	d, err := s.Fulfillment.Document(ctx, orderID, docID)
	if err != nil {
		return d, nil, err
	}
	rc, err := s.Files.Open(ctx, d.StorageKey)
	return d, rc, err
}

// ---------------------------------------------------------------------------
// Retiro y entrega al courier (CU-05): requiere el PERMISO Despacho
// ---------------------------------------------------------------------------

func canDispatch(id tenant.Identity) bool { return id.HasPermission(tenant.PermDespacho) }

func (s *Service) ReadyByCourier(ctx context.Context, id tenant.Identity, scope []int64) ([]ports.CourierQueue, error) {
	if !canDispatch(id) && !id.HasRole(tenant.RoleAdmin, tenant.RoleJefeOps) {
		return nil, domain.ErrForbidden
	}
	return s.Fulfillment.ReadyByCourier(ctx, scope)
}

type ManifestResult struct {
	Manifest ports.Manifest `json:"manifest"`
	Excluded []string       `json:"excluded"` // órdenes que no entraron y por qué
}

// CreateManifest arma el manifiesto con las órdenes Listas para retiro del
// courier. Las que el courier no cubre pasan a Incidencia y no entran.
func (s *Service) CreateManifest(ctx context.Context, id tenant.Identity, scope []int64, courier string, orderIDs []int64) (ManifestResult, error) {
	if !canDispatch(id) {
		return ManifestResult{}, fail(domain.ErrForbidden, "Necesitas el permiso Despacho.")
	}
	courier = strings.ToLower(strings.TrimSpace(courier))
	if courier == "" {
		return ManifestResult{}, fail(domain.ErrInvalid, "Indica el courier.")
	}
	orders, _, err := s.Orders.List(ctx, ports.ListFilter{CompanyIDs: scope, Statuses: []string{string(domain.StatusReadyPickup)},
		Courier: courier, IDs: orderIDs, Limit: 500})
	if err != nil {
		return ManifestResult{}, err
	}
	cs, err := s.Rules.CourierSettings(ctx, courier)
	if err != nil {
		return ManifestResult{}, err
	}
	// Sin etiqueta no se entrega (Traspaso Órdenes A1). Si el operador eligió las
	// órdenes, se rechaza todo antes de tocar nada; si no, se dejan fuera.
	if len(orderIDs) > 0 {
		var blocked []string
		for _, o := range orders {
			if reason := labelBlock(o); reason != "" {
				blocked = append(blocked, fmt.Sprintf("#%d %s: %s", o.ID, o.ExternalRef, reason))
			}
		}
		if len(blocked) > 0 {
			return ManifestResult{}, fail(domain.ErrInvalid, "Sin etiqueta no se entrega al courier. Quita del manifiesto: %s.", strings.Join(blocked, "; "))
		}
	}
	var include []int64
	res := ManifestResult{Excluded: []string{}}
	for _, o := range orders {
		if reason := labelBlock(o); reason != "" {
			res.Excluded = append(res.Excluded, fmt.Sprintf("#%d: %s", o.ID, reason))
			continue
		}
		if !cs.CoversAll && !containsFold(cs.Communes, o.Commune) {
			reason := fmt.Sprintf("El courier %s no tiene cobertura en %s", courier, o.Commune)
			if from, err := o.Incident(domain.IncidentCourierCover); err == nil {
				_, _ = s.move(ctx, o, from, domain.EvIncident, id.Actor(), reason+". Corrige dirección o courier.", ports.TransitionOpts{})
			}
			res.Excluded = append(res.Excluded, fmt.Sprintf("#%d: %s (pasó a Incidencia)", o.ID, reason))
			continue
		}
		include = append(include, o.ID)
	}
	if len(include) == 0 {
		return res, fail(domain.ErrInvalid, "No hay órdenes Listas para retiro de %s disponibles para un manifiesto.", courier)
	}
	res.Manifest, err = s.Fulfillment.CreateManifest(ctx, courier, include, id.Actor())
	return res, err
}

// Manifest es el detalle de un manifiesto. Con alcance por empresas (RF-03) solo
// se ven sus órdenes; si no tiene ninguna, el manifiesto «no existe».
func (s *Service) Manifest(ctx context.Context, id tenant.Identity, scope []int64, manifestID int64) (ports.Manifest, error) {
	if !canDispatch(id) && !id.HasRole(tenant.RoleAdmin, tenant.RoleJefeOps) {
		return ports.Manifest{}, domain.ErrForbidden
	}
	m, err := s.Fulfillment.Manifest(ctx, manifestID)
	if err != nil {
		return m, err
	}
	if !scopeManifest(&m, scope) {
		return ports.Manifest{}, domain.ErrNotFound
	}
	s.summarize(ctx, &m)
	return m, nil
}

const (
	manifestsDefaultLimit = 20
	manifestsMaxLimit     = 100
)

// Manifests lista los manifiestos con alcance por empresas, filtro por estado y
// courier, y paginación (Traspaso Órdenes A2). Devuelve el total y el límite usado.
func (s *Service) Manifests(ctx context.Context, id tenant.Identity, f ports.ManifestFilter) ([]ports.Manifest, int, int, error) {
	if !canDispatch(id) && !id.HasRole(tenant.RoleAdmin, tenant.RoleJefeOps) {
		return nil, 0, 0, domain.ErrForbidden
	}
	switch f.Status = strings.TrimSpace(f.Status); f.Status {
	case "", "open", "closed":
	default:
		return nil, 0, 0, fail(domain.ErrInvalid, "Estado de manifiesto inválido: usa open o closed.")
	}
	f.Courier = strings.ToLower(strings.TrimSpace(f.Courier))
	f.Limit, f.Offset = clampPage(f.Limit, f.Offset)
	list, total, err := s.Fulfillment.Manifests(ctx, f)
	if err != nil {
		return nil, 0, 0, err
	}
	for i := range list {
		scopeManifest(&list[i], f.CompanyIDs)
	}
	return list, total, f.Limit, nil
}

func clampPage(limit, offset int) (int, int) {
	if limit <= 0 {
		limit = manifestsDefaultLimit
	}
	if limit > manifestsMaxLimit {
		limit = manifestsMaxLimit
	}
	if offset < 0 {
		offset = 0
	}
	return limit, offset
}

// scopeManifest deja solo las líneas de las empresas del alcance (nil = todas) y
// dice si quedó alguna.
func scopeManifest(m *ports.Manifest, scope []int64) bool {
	if scope == nil {
		return true
	}
	allowed := map[int64]bool{}
	for _, c := range scope {
		allowed[c] = true
	}
	lines := m.Lines[:0:0]
	for _, l := range m.Lines {
		if allowed[l.CompanyID] {
			lines = append(lines, l)
		}
	}
	m.Lines = lines
	return len(lines) > 0
}

// ScanPackage marca un bulto como verificado (marcándolo o con lector).
func (s *Service) ScanPackage(ctx context.Context, id tenant.Identity, manifestID int64, code string) (ports.ManifestLine, error) {
	if !canDispatch(id) {
		return ports.ManifestLine{}, fail(domain.ErrForbidden, "Necesitas el permiso Despacho.")
	}
	code = strings.ToUpper(strings.TrimSpace(code))
	if code == "" {
		return ports.ManifestLine{}, fail(domain.ErrInvalid, "Indica el código del bulto.")
	}
	return s.Fulfillment.ScanPackage(ctx, manifestID, code, id.Actor())
}

type CloseResult struct {
	Delivered []int64 `json:"delivered"`
	Pending   []int64 `json:"pending"` // bultos incompletos: quedan para el siguiente retiro
	// Incomplete: entregadas con bultos faltantes por «Despachar igual» (también están en Delivered).
	Incomplete []int64 `json:"incomplete"`
	// NoLabel: sin etiqueta utilizable al cerrar (también están en Pending).
	NoLabel []int64 `json:"noLabel"`
}

// labelBlock dice por qué la orden no puede entregarse al courier por su
// etiqueta, o "" si puede: etiqueta lista, o courier con estrategia «Buscar en
// oficina» (no lleva etiqueta de API).
func labelBlock(o domain.Order) string {
	if o.LabelStrategy == domain.LabelStrategyOffice {
		return ""
	}
	switch o.LabelStatus {
	case domain.LabelReady, domain.LabelOffice:
		return ""
	case domain.LabelPending:
		return "la etiqueta aún se está generando"
	case domain.LabelFailed:
		return "la etiqueta falló (reintenta o corrige los datos)"
	default:
		return "no tiene etiqueta"
	}
}

// CloseManifest - el courier retira: se registran los datos de quien retira y
// las órdenes completas pasan a «Entregada al courier». Una orden con bultos
// faltantes queda para el siguiente retiro (H-13 escenario 2), salvo que venga
// en anyway: «Despachar igual» autorizado por Jefe o Admin con motivo (H-13-T08).
// CloseInput son los datos del cierre del manifiesto (POST /close).
type CloseInput struct {
	PickerName   string `json:"pickerName"`
	PickerID     string `json:"pickerId"`
	VehiclePlate string `json:"vehiclePlate"`
	// TransportCompany: empresa del transporte de quien retira (A3).
	TransportCompany string `json:"transportCompany"`
	Notes            string `json:"notes"`
	// Observations: observación opcional por orden del manifiesto (A4).
	Observations []ports.ManifestObservation `json:"observations"`
	// «Despachar igual» (H-13-T08): órdenes con bultos faltantes que se autorizan.
	DispatchAnyway []DispatchAnyway `json:"dispatchAnyway"`
}

const (
	maxTransportCompany = 120
	maxObservation      = 500
	transportPrefix     = "Empresa del transporte:"
	observationPrefix   = "Observación · #"
)

func (s *Service) CloseManifest(ctx context.Context, id tenant.Identity, manifestID int64, in CloseInput) (CloseResult, error) {
	if !canDispatch(id) {
		return CloseResult{}, fail(domain.ErrForbidden, "Necesitas el permiso Despacho.")
	}
	pickerName, pickerID, plate := strings.TrimSpace(in.PickerName), strings.TrimSpace(in.PickerID), strings.ToUpper(strings.TrimSpace(in.VehiclePlate))
	if pickerName == "" {
		return CloseResult{}, fail(domain.ErrInvalid, "Registra el nombre de quien retira.")
	}
	m, err := s.Fulfillment.Manifest(ctx, manifestID)
	if err != nil {
		return CloseResult{}, err
	}
	if m.Status != "open" {
		return CloseResult{}, fail(domain.ErrConflict, "El manifiesto ya está cerrado.")
	}
	company, notes, obs, err := closeDetails(m, in)
	if err != nil {
		return CloseResult{}, err
	}
	authorized, err := checkDispatchAnyway(id, m, in.DispatchAnyway)
	if err != nil {
		return CloseResult{}, err
	}
	res := CloseResult{Delivered: []int64{}, Pending: []int64{}, Incomplete: []int64{}, NoLabel: []int64{}}
	evidence := fmt.Sprintf("Manifiesto #%d · retira %s", m.ID, pickerName)
	if pickerID != "" {
		evidence += " (" + pickerID + ")"
	}
	if plate != "" {
		evidence += " · patente " + plate
	}
	for _, l := range m.Lines {
		if l.Status != "included" {
			continue
		}
		complete := len(l.Packages) > 0
		for _, p := range l.Packages {
			complete = complete && p.Scanned
		}
		o, err := s.Orders.Get(ctx, nil, l.OrderID)
		if err != nil {
			return res, err
		}
		// La etiqueta pudo fallar o anularse después de armar el manifiesto: la
		// orden queda para el siguiente retiro y «Despachar igual» no lo salta.
		if labelBlock(o) != "" {
			_ = s.Fulfillment.SetLineStatus(ctx, m.ID, l.OrderID, "pending_packages", "")
			res.Pending = append(res.Pending, l.OrderID)
			res.NoLabel = append(res.NoLabel, l.OrderID)
			continue
		}
		if reason, ok := authorized[l.OrderID]; ok && !complete && o.Status == domain.StatusReadyPickup {
			if err := s.dispatchIncomplete(ctx, id, m, l, o, reason, evidence); err != nil {
				_ = s.Fulfillment.SetLineStatus(ctx, m.ID, l.OrderID, "pending_packages", "")
				res.Pending = append(res.Pending, l.OrderID)
				continue
			}
			_ = s.Fulfillment.SetLineStatus(ctx, m.ID, l.OrderID, "delivered", "")
			res.Delivered = append(res.Delivered, l.OrderID)
			res.Incomplete = append(res.Incomplete, l.OrderID)
			continue
		}
		if !complete || o.Status != domain.StatusReadyPickup {
			_ = s.Fulfillment.SetLineStatus(ctx, m.ID, l.OrderID, "pending_packages", "")
			res.Pending = append(res.Pending, l.OrderID)
			continue
		}
		from, err := o.Apply(domain.EvHandOver)
		if err != nil {
			continue
		}
		if _, err := s.move(ctx, o, from, domain.EvHandOver, id.Actor(), fmt.Sprintf("%s · %d bulto(s)", evidence, len(l.Packages)), ports.TransitionOpts{}); err != nil {
			_ = s.Fulfillment.SetLineStatus(ctx, m.ID, l.OrderID, "pending_packages", "")
			res.Pending = append(res.Pending, l.OrderID)
			continue
		}
		_ = s.Fulfillment.SetLineStatus(ctx, m.ID, l.OrderID, "delivered", "")
		res.Delivered = append(res.Delivered, l.OrderID)
	}
	m.PickerName, m.PickerID, m.VehiclePlate, m.TransportCompany, m.Notes = pickerName, pickerID, plate, company, notes
	return res, s.Fulfillment.CloseManifest(ctx, m, obs, id.Actor())
}

// closeDetails valida la empresa del transporte y las observaciones del cierre.
// Compatibilidad con el front que las manda dentro de notes: si los campos
// vienen vacíos, saca de notes la línea «Empresa del transporte: X» y las
// líneas «Observación · #ref · texto» de órdenes del manifiesto.
func closeDetails(m ports.Manifest, in CloseInput) (company, notes string, obs []ports.ManifestObservation, err error) {
	company = strings.TrimSpace(in.TransportCompany)
	byRef := map[string]int64{}
	inManifest := map[int64]bool{}
	for _, l := range m.Lines {
		byRef[l.ExternalRef] = l.OrderID
		inManifest[l.OrderID] = true
	}
	var keep []string
	for _, line := range strings.Split(in.Notes, "\n") {
		t := strings.TrimSpace(line)
		switch {
		case company == "" && strings.HasPrefix(t, transportPrefix):
			company = strings.TrimSpace(strings.TrimPrefix(t, transportPrefix))
			continue
		case len(in.Observations) == 0 && strings.HasPrefix(t, observationPrefix):
			ref, text, ok := strings.Cut(strings.TrimPrefix(t, observationPrefix), " · ")
			if oid, found := byRef[ref]; ok && found {
				obs = append(obs, ports.ManifestObservation{OrderID: oid, Text: text})
				continue
			}
		}
		keep = append(keep, line)
	}
	notes = strings.TrimSpace(strings.Join(keep, "\n"))
	if utf8.RuneCountInString(company) > maxTransportCompany {
		return "", "", nil, fail(domain.ErrInvalid, "La empresa del transporte admite hasta %d caracteres.", maxTransportCompany)
	}
	obs = append(obs, in.Observations...)
	out := make([]ports.ManifestObservation, 0, len(obs))
	for _, o := range obs {
		o.Text = strings.TrimSpace(o.Text)
		if o.Text == "" {
			continue
		}
		if !inManifest[o.OrderID] {
			return "", "", nil, fail(domain.ErrInvalid, "La orden #%d no está en el manifiesto #%d.", o.OrderID, m.ID)
		}
		if utf8.RuneCountInString(o.Text) > maxObservation {
			return "", "", nil, fail(domain.ErrInvalid, "La observación de la orden #%d admite hasta %d caracteres.", o.OrderID, maxObservation)
		}
		out = append(out, o)
	}
	return company, notes, out, nil
}
