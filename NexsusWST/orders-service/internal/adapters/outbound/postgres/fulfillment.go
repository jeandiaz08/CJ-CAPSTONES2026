package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nexuswst/orders-service/internal/domain"
	"github.com/nexuswst/orders-service/internal/ports"
)

// FulfillmentRepository - bultos, documentos, cola de empaque, manifiestos y
// cargas masivas (RF-09, RF-18 a RF-24).
type FulfillmentRepository struct{ db *pgxpool.Pool }

func NewFulfillmentRepository(db *pgxpool.Pool) *FulfillmentRepository {
	return &FulfillmentRepository{db: db}
}

var _ ports.FulfillmentRepository = (*FulfillmentRepository)(nil)

// ---------------- Bultos ----------------

func (r *FulfillmentRepository) Packages(ctx context.Context, orderID int64) ([]domain.Package, error) {
	rows, err := r.db.Query(ctx, `SELECT p.id, p.code, p.weight_kg::float8, p.length_cm::float8, p.width_cm::float8, p.height_cm::float8,
 COALESCE((SELECT ms.manifest_id FROM manifest_scans ms WHERE ms.package_id=p.id ORDER BY ms.scanned_at DESC, ms.manifest_id DESC LIMIT 1),
 (SELECT ml.manifest_id FROM manifest_lines ml WHERE ml.order_id=p.order_id AND ml.status IN ('included','pending_packages','delivered') ORDER BY ml.manifest_id DESC LIMIT 1))
 FROM order_packages p WHERE p.order_id=$1 ORDER BY p.id`, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Package{}
	for rows.Next() {
		var p domain.Package
		if err := rows.Scan(&p.ID, &p.Code, &p.WeightKg, &p.LengthCm, &p.WidthCm, &p.HeightCm, &p.ManifestID); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// ReplacePackages vuelve a registrar los bultos; el código es NX-<orden>-<n>.
func (r *FulfillmentRepository) ReplacePackages(ctx context.Context, orderID int64, p []domain.Package, actor string, userID int64) ([]domain.Package, error) {
	err := pgx.BeginFunc(ctx, r.db, func(tx pgx.Tx) error {
		var before int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM order_packages WHERE order_id=$1`, orderID).Scan(&before); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM order_packages WHERE order_id=$1`, orderID); err != nil {
			return err
		}
		for i, x := range p {
			if _, err := tx.Exec(ctx, `INSERT INTO order_packages (order_id, code, weight_kg, length_cm, width_cm, height_cm, created_by)
				VALUES ($1,$2,$3,$4,$5,$6,$7)`, orderID, fmt.Sprintf("NX-%d-%d", orderID, i+1), x.WeightKg, x.LengthCm, x.WidthCm, x.HeightCm, userID); err != nil {
				return err
			}
		}
		reason := fmt.Sprintf("%d bulto(s) registrados", len(p))
		if before != len(p) { // la etiqueta trae una página por bulto
			tag, err := tx.Exec(ctx, `DELETE FROM order_labels WHERE order_id=$1`, orderID)
			if err != nil {
				return err
			}
			if tag.RowsAffected() > 0 {
				reason += ". La etiqueta anterior quedó sin efecto"
			}
		}
		return addEvent(ctx, tx, orderID, "packages", "register", "", "", actor, reason)
	})
	if err != nil {
		return nil, err
	}
	return r.Packages(ctx, orderID)
}

// PackingQueue: Preparadas + «En empaque» tomadas por el usuario y, con includeDisabled,
// por alguien que hoy está deshabilitado. Prioridad primero y luego lo más antiguo.
func (r *FulfillmentRepository) PackingQueue(ctx context.Context, ids []int64, userID int64, includeDisabled bool) ([]domain.Order, error) {
	rows, err := r.db.Query(ctx, `SELECT `+cols+` FROM `+fromOrders+`
		WHERE ($1::bigint[] IS NULL OR o.company_id = ANY($1))
		  AND (o.status='picked' OR (o.status='packing' AND (o.claimed_by=$2 OR ($3 AND cu.id IS NULL))))
		ORDER BY o.priority DESC, o.created_at, o.id LIMIT 300`, ids, userID, includeDisabled)
	if err != nil {
		return nil, err
	}
	var out []domain.Order
	for rows.Next() {
		o, err := scan(rows)
		if err != nil {
			rows.Close()
			return nil, err
		}
		out = append(out, o)
	}
	rows.Close()
	if out == nil {
		out = []domain.Order{}
	}
	return out, loadItemsBulk(ctx, r.db, out)
}

// PackingClaimsOfInactiveUsers: «En empaque» tomadas por un usuario inactivo o inexistente.
// users es del Core y aquí solo se lee (DA-12).
func (r *FulfillmentRepository) PackingClaimsOfInactiveUsers(ctx context.Context, limit int) ([]domain.Order, error) {
	rows, err := r.db.Query(ctx, `SELECT `+cols+` FROM `+fromOrders+`
		WHERE o.status='packing' AND o.claimed_by IS NOT NULL
		  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id=o.claimed_by AND u.active)
		ORDER BY o.id LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	var out []domain.Order
	for rows.Next() {
		o, err := scan(rows)
		if err != nil {
			rows.Close()
			return nil, err
		}
		out = append(out, o)
	}
	rows.Close()
	return out, rows.Err()
}

// ---------------- Documentos ----------------

const docCols = `id, order_id, company_id, kind, filename, content_type, size_bytes, sha256, storage_key, uploaded_by, uploaded_at`

func scanDoc(row pgx.Row) (ports.Document, error) {
	var d ports.Document
	err := row.Scan(&d.ID, &d.OrderID, &d.CompanyID, &d.Kind, &d.Filename, &d.ContentType, &d.SizeBytes, &d.SHA256, &d.StorageKey, &d.UploadedBy, &d.UploadedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return d, domain.ErrNotFound
	}
	return d, err
}

func (r *FulfillmentRepository) AddDocument(ctx context.Context, d ports.Document) (ports.Document, error) {
	return scanDoc(r.db.QueryRow(ctx, `INSERT INTO order_documents (order_id, company_id, kind, filename, content_type, size_bytes, sha256, storage_key, uploaded_by)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING `+docCols,
		d.OrderID, d.CompanyID, d.Kind, d.Filename, d.ContentType, d.SizeBytes, d.SHA256, d.StorageKey, d.UploadedBy))
}

func (r *FulfillmentRepository) Documents(ctx context.Context, orderID int64) ([]ports.Document, error) {
	rows, err := r.db.Query(ctx, `SELECT `+docCols+` FROM order_documents WHERE order_id=$1 ORDER BY id`, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ports.Document{}
	for rows.Next() {
		d, err := scanDoc(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (r *FulfillmentRepository) Document(ctx context.Context, orderID, docID int64) (ports.Document, error) {
	return scanDoc(r.db.QueryRow(ctx, `SELECT `+docCols+` FROM order_documents WHERE order_id=$1 AND id=$2`, orderID, docID))
}

// ---------------- Etiquetas ----------------

// labelLease: si el proceso cae a mitad de un intento, la etiqueta se vuelve a pedir pasado este plazo.
const labelLease = `interval '2 minutes'`

// RequestLabel deja la etiqueta pendiente y lista para pedirla. Una que ya llegó no se toca.
func (r *FulfillmentRepository) RequestLabel(ctx context.Context, o domain.Order, actor string) error {
	_, err := r.db.Exec(ctx, `INSERT INTO order_labels (order_id, company_id, warehouse, status, requested_by)
		VALUES ($1,$2,$3,'pending',$4)
		ON CONFLICT (order_id) DO UPDATE SET status='pending', attempts=0, next_attempt_at=now(), last_error=NULL, updated_at=now()
		WHERE order_labels.status<>'ready'`, o.ID, o.CompanyID, o.Warehouse, actor)
	return err
}

func (r *FulfillmentRepository) ClaimLabel(ctx context.Context, orderID int64) (int, bool, error) {
	var attempt int
	err := r.db.QueryRow(ctx, `UPDATE order_labels SET attempts=attempts+1, next_attempt_at=now()+`+labelLease+`, updated_at=now()
		WHERE order_id=$1 AND status='pending' AND next_attempt_at<=now() RETURNING attempts`, orderID).Scan(&attempt)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, false, nil
	}
	return attempt, err == nil, err
}

func (r *FulfillmentRepository) ClaimDueLabels(ctx context.Context, limit int) ([]ports.LabelClaim, error) {
	rows, err := r.db.Query(ctx, `UPDATE order_labels SET attempts=attempts+1, next_attempt_at=now()+`+labelLease+`, updated_at=now()
		WHERE order_id IN (SELECT order_id FROM order_labels WHERE status='pending' AND next_attempt_at<=now()
			ORDER BY next_attempt_at LIMIT $1 FOR UPDATE SKIP LOCKED)
		RETURNING order_id, attempts`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ports.LabelClaim
	for rows.Next() {
		var c ports.LabelClaim
		if err := rows.Scan(&c.OrderID, &c.Attempt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (r *FulfillmentRepository) RetryLabel(ctx context.Context, orderID int64, attempt int, delay time.Duration, reason string) error {
	_, err := r.db.Exec(ctx, `UPDATE order_labels SET next_attempt_at=now()+make_interval(secs => $3), last_error=$4, updated_at=now()
		WHERE order_id=$1 AND status='pending' AND attempts=$2`, orderID, attempt, delay.Seconds(), reason)
	return err
}

func (r *FulfillmentRepository) FailLabel(ctx context.Context, orderID int64, attempt int, reason, actor string) error {
	return pgx.BeginFunc(ctx, r.db, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE order_labels SET status='failed', last_error=$3, updated_at=now()
			WHERE order_id=$1 AND status='pending' AND attempts=$2`, orderID, attempt, reason)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		return addEvent(ctx, tx, orderID, "label", "failed", "", "", actor, fmt.Sprintf("El courier no entregó la etiqueta tras %d intentos", attempt))
	})
}

func (r *FulfillmentRepository) ClearLabel(ctx context.Context, orderID int64) error {
	_, err := r.db.Exec(ctx, `DELETE FROM order_labels WHERE order_id=$1 AND status<>'ready'`, orderID)
	return err
}

// CompleteLabel guarda la etiqueta recibida. Devuelve false si ya no corresponde: se invalidó
// o cambió la cantidad de bultos mientras se pedía. No sube la versión de la orden, para que
// una etiqueta que llega sola no le dé un conflicto a quien está empacando.
func (r *FulfillmentRepository) CompleteLabel(ctx context.Context, d ports.Document, trackingCode string, packages int, actor string) (bool, error) {
	done := false
	err := pgx.BeginFunc(ctx, r.db, func(tx pgx.Tx) error {
		var status string
		err := tx.QueryRow(ctx, `SELECT status FROM order_labels WHERE order_id=$1 FOR UPDATE`, d.OrderID).Scan(&status)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		var current int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM order_packages WHERE order_id=$1`, d.OrderID).Scan(&current); err != nil {
			return err
		}
		if status != "pending" || current != packages {
			return nil
		}
		var docID int64
		if err := tx.QueryRow(ctx, `INSERT INTO order_documents (order_id, company_id, kind, filename, content_type, size_bytes, sha256, storage_key, uploaded_by)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, d.OrderID, d.CompanyID, d.Kind, d.Filename, d.ContentType, d.SizeBytes, d.SHA256, d.StorageKey, d.UploadedBy).Scan(&docID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE order_labels SET status='ready', document_id=$2, last_error=NULL, updated_at=now() WHERE order_id=$1`, d.OrderID, docID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE orders SET courier_code=COALESCE(NULLIF(courier_code,''),NULLIF($2,'')), updated_at=now() WHERE id=$1`, d.OrderID, trackingCode); err != nil {
			return err
		}
		done = true
		return addEvent(ctx, tx, d.OrderID, "label", "ready", "", "", actor, fmt.Sprintf("Etiqueta lista (%d bulto/s)", packages))
	})
	return done && err == nil, err
}

// ---------------- Retiro y manifiestos ----------------

func (r *FulfillmentRepository) ReadyByCourier(ctx context.Context, ids []int64) ([]ports.CourierQueue, error) {
	rows, err := r.db.Query(ctx, `
		SELECT COALESCE(o.courier,'(sin courier)'), count(DISTINCT o.id), count(p.id)
		FROM orders o LEFT JOIN order_packages p ON p.order_id=o.id
		WHERE o.status='ready_pickup' AND ($1::bigint[] IS NULL OR o.company_id = ANY($1))
		GROUP BY 1 ORDER BY 1`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ports.CourierQueue{}
	for rows.Next() {
		var q ports.CourierQueue
		if err := rows.Scan(&q.Courier, &q.Orders, &q.Packages); err != nil {
			return nil, err
		}
		out = append(out, q)
	}
	return out, rows.Err()
}

func (r *FulfillmentRepository) CreateManifest(ctx context.Context, courier string, orderIDs []int64, actor string) (ports.Manifest, error) {
	var id int64
	err := pgx.BeginFunc(ctx, r.db, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `INSERT INTO manifests (courier, created_by) VALUES ($1,$2) RETURNING id`, courier, actor).Scan(&id); err != nil {
			return err
		}
		added := 0
		for _, oid := range orderIDs {
			// Una orden en otro manifiesto abierto no se repite.
			tag, err := tx.Exec(ctx, `INSERT INTO manifest_lines (manifest_id, order_id) SELECT $1, $2
				WHERE NOT EXISTS (SELECT 1 FROM manifest_lines WHERE order_id=$2 AND status='included')`, id, oid)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 1 {
				added++
				if err := addEvent(ctx, tx, oid, "manifest", "add", "", "", actor, fmt.Sprintf("Agregada al manifiesto #%d", id)); err != nil {
					return err
				}
			}
		}
		if added == 0 {
			return fmt.Errorf("%w: todas las órdenes ya están en un manifiesto abierto", domain.ErrConflict)
		}
		return nil
	})
	if err != nil {
		return ports.Manifest{}, err
	}
	return r.Manifest(ctx, id)
}

func (r *FulfillmentRepository) Manifest(ctx context.Context, id int64) (ports.Manifest, error) {
	var m ports.Manifest
	err := r.db.QueryRow(ctx, `SELECT id, courier, status, created_by, created_at, COALESCE(closed_by,''), closed_at,
		COALESCE(picker_name,''), COALESCE(picker_id,''), COALESCE(vehicle_plate,''), COALESCE(transport_company,''), COALESCE(notes,'')
		FROM manifests WHERE id=$1`, id).Scan(&m.ID, &m.Courier, &m.Status, &m.CreatedBy, &m.CreatedAt, &m.ClosedBy, &m.ClosedAt,
		&m.PickerName, &m.PickerID, &m.VehiclePlate, &m.TransportCompany, &m.Notes)
	if errors.Is(err, pgx.ErrNoRows) {
		return m, domain.ErrNotFound
	}
	if err != nil {
		return m, err
	}
	rows, err := r.db.Query(ctx, `
		SELECT l.order_id, o.company_id, o.external_ref, COALESCE(o.recipient_name,''), COALESCE(o.address_line,''),
		       COALESCE(o.commune,''), l.status, COALESCE(l.moved_to,'')
		FROM manifest_lines l JOIN orders o ON o.id=l.order_id WHERE l.manifest_id=$1 ORDER BY l.order_id`, id)
	if err != nil {
		return m, err
	}
	m.Lines = []ports.ManifestLine{}
	for rows.Next() {
		var l ports.ManifestLine
		if err := rows.Scan(&l.OrderID, &l.CompanyID, &l.ExternalRef, &l.RecipientName, &l.AddressLine, &l.Commune, &l.Status, &l.MovedTo); err != nil {
			rows.Close()
			return m, err
		}
		m.Lines = append(m.Lines, l)
	}
	rows.Close()
	for i := range m.Lines {
		if m.Lines[i].Packages, err = r.bundles(ctx, id, m.Lines[i].OrderID); err != nil {
			return m, err
		}
	}
	return m, nil
}

func (r *FulfillmentRepository) bundles(ctx context.Context, manifestID, orderID int64) ([]ports.ManifestBundle, error) {
	rows, err := r.db.Query(ctx, `
		SELECT p.id, p.code, EXISTS (SELECT 1 FROM manifest_scans s WHERE s.manifest_id=$1 AND s.package_id=p.id)
		FROM order_packages p WHERE p.order_id=$2 ORDER BY p.id`, manifestID, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ports.ManifestBundle{}
	for rows.Next() {
		var b ports.ManifestBundle
		if err := rows.Scan(&b.ID, &b.Code, &b.Scanned); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

func (r *FulfillmentRepository) Manifests(ctx context.Context, f ports.ManifestFilter) ([]ports.Manifest, int, error) {
	rows, err := r.db.Query(ctx, `
		SELECT m.id, count(*) OVER () FROM manifests m
		WHERE ($1='' OR m.status=$1) AND ($2='' OR m.courier=$2)
		  AND ($3::bigint[] IS NULL OR EXISTS (SELECT 1 FROM manifest_lines l JOIN orders o ON o.id=l.order_id
		                                       WHERE l.manifest_id=m.id AND o.company_id = ANY($3)))
		ORDER BY m.id DESC LIMIT $4 OFFSET $5`, f.Status, f.Courier, f.CompanyIDs, f.Limit, f.Offset)
	if err != nil {
		return nil, 0, err
	}
	var ids []int64
	total := 0
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id, &total); err != nil {
			rows.Close()
			return nil, 0, err
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	if len(ids) == 0 && f.Offset > 0 {
		// Página fuera de rango: el total se cuenta aparte.
		if err := r.db.QueryRow(ctx, `SELECT count(*) FROM manifests m
			WHERE ($1='' OR m.status=$1) AND ($2='' OR m.courier=$2)
			  AND ($3::bigint[] IS NULL OR EXISTS (SELECT 1 FROM manifest_lines l JOIN orders o ON o.id=l.order_id
			                                       WHERE l.manifest_id=m.id AND o.company_id = ANY($3)))`,
			f.Status, f.Courier, f.CompanyIDs).Scan(&total); err != nil {
			return nil, 0, err
		}
	}
	out := make([]ports.Manifest, 0, len(ids))
	for _, id := range ids {
		m, err := r.Manifest(ctx, id)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, m)
	}
	return out, total, nil
}

func (r *FulfillmentRepository) ScanPackage(ctx context.Context, manifestID int64, code, actor string) (ports.ManifestLine, error) {
	var pkgID, orderID int64
	var open bool
	err := r.db.QueryRow(ctx, `
		SELECT p.id, p.order_id, m.status='open'
		FROM order_packages p
		JOIN manifest_lines l ON l.order_id=p.order_id AND l.manifest_id=$1 AND l.status='included'
		JOIN manifests m ON m.id=l.manifest_id
		WHERE p.code=$2`, manifestID, code).Scan(&pkgID, &orderID, &open)
	if errors.Is(err, pgx.ErrNoRows) {
		return ports.ManifestLine{}, fmt.Errorf("%w: el bulto %s no pertenece a este manifiesto", domain.ErrInvalid, code)
	}
	if err != nil {
		return ports.ManifestLine{}, err
	}
	if !open {
		return ports.ManifestLine{}, fmt.Errorf("%w: el manifiesto ya está cerrado", domain.ErrConflict)
	}
	if _, err := r.db.Exec(ctx, `INSERT INTO manifest_scans (manifest_id, package_id, scanned_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
		manifestID, pkgID, actor); err != nil {
		return ports.ManifestLine{}, err
	}
	m, err := r.Manifest(ctx, manifestID)
	if err != nil {
		return ports.ManifestLine{}, err
	}
	for _, l := range m.Lines {
		if l.OrderID == orderID {
			return l, nil
		}
	}
	return ports.ManifestLine{}, domain.ErrNotFound
}

func (r *FulfillmentRepository) SetLineStatus(ctx context.Context, manifestID, orderID int64, status, movedTo string) error {
	_, err := r.db.Exec(ctx, `UPDATE manifest_lines SET status=$3, moved_to=NULLIF($4,'') WHERE manifest_id=$1 AND order_id=$2`,
		manifestID, orderID, status, movedTo)
	return err
}

func (r *FulfillmentRepository) OpenManifestOf(ctx context.Context, orderID int64) (int64, error) {
	var id int64
	err := r.db.QueryRow(ctx, `SELECT l.manifest_id FROM manifest_lines l JOIN manifests m ON m.id=l.manifest_id
		WHERE l.order_id=$1 AND l.status='included' AND m.status='open'`, orderID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	return id, err
}

func (r *FulfillmentRepository) CloseManifest(ctx context.Context, m ports.Manifest, obs []ports.ManifestObservation, actor string) error {
	return pgx.BeginFunc(ctx, r.db, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE manifests SET status='closed', closed_by=$2, closed_at=now(), picker_name=$3,
			picker_id=NULLIF($4,''), vehicle_plate=NULLIF($5,''), transport_company=NULLIF($6,''), notes=NULLIF($7,'')
			WHERE id=$1 AND status='open'`,
			m.ID, actor, m.PickerName, m.PickerID, m.VehiclePlate, m.TransportCompany, m.Notes)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return domain.ErrConflict
		}
		for _, o := range obs {
			details := map[string]any{"kind": "observacion_entrega", "manifestId": m.ID}
			if err := addEventDetails(ctx, tx, o.OrderID, "manifest", "observation", "", "", actor, o.Text, details); err != nil {
				return err
			}
		}
		return nil
	})
}

// ---------------- Cargas masivas ----------------

func (r *FulfillmentRepository) SaveImport(ctx context.Context, companyID int64, filename string, total, created int, errs []ports.RowError, actor string) (int64, error) {
	raw, _ := json.Marshal(errs)
	failed := map[int]bool{}
	for _, e := range errs {
		failed[e.Row] = true
	}
	var id int64
	err := r.db.QueryRow(ctx, `INSERT INTO order_imports (company_id, filename, total_rows, created, failed, errors, created_by)
		VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, companyID, filename, total, created, len(failed), raw, actor).Scan(&id)
	return id, err
}
