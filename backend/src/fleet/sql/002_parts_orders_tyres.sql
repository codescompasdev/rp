-- Dijelovi, nabavka, radni nalozi, gume, dobavljači i pravila obavještenja.
BEGIN;

ALTER TABLE fleet.settings
  ADD COLUMN tyre_warn_mm  numeric(3,1) NOT NULL DEFAULT 4 CHECK (tyre_warn_mm > 0),
  ADD COLUMN rules_off     text[] NOT NULL DEFAULT '{}';   -- isključena obavještenja
UPDATE fleet.settings SET privacy_notice_text =
'Dok je tvoja smjena otvorena, telefon šalje lokaciju kamiona firmi Milkus. Kad završiš smjenu, lokacija se više ne bilježi.

Zašto: da se zna gdje je kamion, koliko je prešao i da se na vrijeme uradi servis.
Ko vidi: vlasnik i voditelj voznog parka. Ti vidiš svoje vožnje.
Koliko se čuva: tačne lokacije 6 mjeseci, a pregled vožnje dok firmi treba.
Tvoja prava: možeš tražiti uvid, ispravku ili prigovoriti voditelju ili Agenciji za zaštitu ličnih podataka BiH.'
WHERE privacy_notice_text = '';

CREATE FUNCTION fleet.today() RETURNS date LANGUAGE sql STABLE AS
$$ SELECT (now() AT TIME ZONE (SELECT timezone FROM fleet.settings))::date $$;

ALTER TABLE fleet.documents ADD COLUMN cost numeric(10,2) CHECK (cost >= 0),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE fleet.defects ADD COLUMN category text, ADD COLUMN client_uuid uuid UNIQUE;

-- Od koga kupujemo i ko popravlja
CREATE TABLE fleet.partners (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL CHECK (btrim(name) <> ''),
  kind          text NOT NULL DEFAULT 'dijelovi' CHECK (kind IN ('dijelovi','radionica','gume','ulja','ostalo')),
  contact       text, phone text, city text, note text,
  payment_days  int CHECK (payment_days >= 0),
  archived_at   timestamptz
);

CREATE TABLE fleet.parts (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL CHECK (btrim(name) <> ''),
  spec        text, catalog_no text,
  category    text NOT NULL DEFAULT 'ostalo'
                CHECK (category IN ('ulja','filteri','kocnice','elektrika','ovjes','ostalo')),
  unit        text NOT NULL DEFAULT 'kom' CHECK (unit IN ('kom','l','set','m','kg')),
  min_qty     numeric(10,2) NOT NULL DEFAULT 0 CHECK (min_qty >= 0),
  fits        text,
  last_price  numeric(10,2) CHECK (last_price >= 0),
  archived_at timestamptz
);

CREATE TABLE fleet.work_orders (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code          text NOT NULL UNIQUE,
  vehicle_id    bigint NOT NULL REFERENCES fleet.vehicles(id),
  title         text NOT NULL CHECK (btrim(title) <> ''),
  kind          text NOT NULL DEFAULT 'kvar' CHECK (kind IN ('redovni','kvar','gume','registracija','ostalo')),
  status        text NOT NULL DEFAULT 'prijavljeno'
                  CHECK (status IN ('prijavljeno','ceka_dijelove','u_radu','gotovo','otkazan')),
  defect_id     bigint REFERENCES fleet.defects(id),
  partner_id    bigint REFERENCES fleet.partners(id),    -- radionica; prazno = naš majstor
  planned_on    date,
  labor_cost    numeric(10,2) NOT NULL DEFAULT 0 CHECK (labor_cost >= 0),
  note          text,
  record_id     bigint REFERENCES fleet.service_records(id),
  created_by    text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  closed_at     timestamptz,
  CHECK ((status IN ('gotovo','otkazan')) = (closed_at IS NOT NULL))
);
CREATE INDEX work_orders_open ON fleet.work_orders (vehicle_id) WHERE closed_at IS NULL;
CREATE TABLE fleet.work_order_plans (
  order_id bigint NOT NULL REFERENCES fleet.work_orders(id) ON DELETE CASCADE,
  plan_id  bigint NOT NULL REFERENCES fleet.service_plans(id),
  PRIMARY KEY (order_id, plan_id)
);

CREATE TABLE fleet.purchases (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code            text NOT NULL UNIQUE,
  part_id         bigint REFERENCES fleet.parts(id),
  name            text NOT NULL CHECK (btrim(name) <> ''),
  catalog_no      text,
  qty             numeric(10,2) NOT NULL CHECK (qty > 0),
  unit            text NOT NULL DEFAULT 'kom' CHECK (unit IN ('kom','l','set','m','kg')),
  purpose         text NOT NULL CHECK (purpose IN ('kvar','servis','magacin','gume')),
  vehicle_id      bigint REFERENCES fleet.vehicles(id),
  order_id        bigint REFERENCES fleet.work_orders(id),
  reason          text,
  partner_id      bigint REFERENCES fleet.partners(id),
  status          text NOT NULL DEFAULT 'trazeno'
                    CHECK (status IN ('trazeno','naruceno','stiglo','ugradjeno','otkazano')),
  price_total     numeric(10,2) CHECK (price_total >= 0),
  expected_on     date,
  warranty_months int CHECK (warranty_months >= 0),
  ordered_at      timestamptz, arrived_at timestamptz,
  created_by      text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'naruceno' OR partner_id IS NOT NULL)
);
CREATE INDEX purchases_open ON fleet.purchases (expected_on) WHERE status IN ('trazeno','naruceno');
CREATE INDEX purchases_order ON fleet.purchases (order_id);

-- Stanje magacina = zbir kretanja
CREATE TABLE fleet.part_moves (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  part_id     bigint NOT NULL REFERENCES fleet.parts(id),
  qty         numeric(10,2) NOT NULL CHECK (qty <> 0),
  reason      text NOT NULL CHECK (reason IN ('prijem','ugradnja','popis','povrat')),
  order_id    bigint REFERENCES fleet.work_orders(id),
  purchase_id bigint REFERENCES fleet.purchases(id),
  note        text,
  created_by  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX part_moves_part ON fleet.part_moves (part_id);

-- Šta ide u kamion po nalogu: iz magacina (part_id) ili naručeno (purchase_id)
CREATE TABLE fleet.work_order_parts (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id       bigint NOT NULL REFERENCES fleet.work_orders(id) ON DELETE CASCADE,
  part_id        bigint REFERENCES fleet.parts(id),
  purchase_id    bigint UNIQUE REFERENCES fleet.purchases(id),
  name           text NOT NULL,
  qty            numeric(10,2) NOT NULL CHECK (qty > 0),
  unit           text NOT NULL DEFAULT 'kom',
  price_total    numeric(10,2),
  installed_at   timestamptz,
  warranty_until date,
  CHECK (num_nonnulls(part_id, purchase_id) >= 1)
);
CREATE INDEX work_order_parts_order ON fleet.work_order_parts (order_id);

CREATE TABLE fleet.tyres (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  brand       text NOT NULL CHECK (btrim(brand) <> ''),
  size        text, dot text,
  season      text NOT NULL DEFAULT 'cijela_godina' CHECK (season IN ('cijela_godina','zimska','ljetna')),
  status      text NOT NULL DEFAULT 'magacin' CHECK (status IN ('na_vozilu','magacin','otpisana')),
  vehicle_id  bigint REFERENCES fleet.vehicles(id),
  position    text,                       -- npr. 1L, 2Rv (osovina, strana, vanjska/unutrašnja)
  fitted_on   date, fitted_km numeric(9,1),
  tread_mm    numeric(4,1) CHECK (tread_mm BETWEEN 0 AND 40),
  measured_on date,
  purchase_id bigint REFERENCES fleet.purchases(id),
  CHECK ((status = 'na_vozilu') = (vehicle_id IS NOT NULL)),
  CHECK ((vehicle_id IS NULL) = (position IS NULL))
);
CREATE UNIQUE INDEX tyres_position ON fleet.tyres (vehicle_id, position) WHERE vehicle_id IS NOT NULL;
CREATE TABLE fleet.tyre_events (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tyre_id     bigint NOT NULL REFERENCES fleet.tyres(id),
  kind        text NOT NULL CHECK (kind IN ('stavljena','skinuta','mjerenje','popravka','otpis')),
  vehicle_id  bigint REFERENCES fleet.vehicles(id),
  position    text, tread_mm numeric(4,1), km numeric(9,1),
  cost        numeric(10,2) CHECK (cost >= 0),
  note        text,
  created_by  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tyre_events_vehicle ON fleet.tyre_events (vehicle_id, created_at DESC);

CREATE VIEW fleet.v_part_stock AS
SELECT p.*, coalesce(m.qty, 0) AS stock, coalesce(r.qty, 0) AS reserved,
       coalesce(m.qty, 0) - coalesce(r.qty, 0) AS available
  FROM fleet.parts p
  LEFT JOIN (SELECT part_id, sum(qty) qty FROM fleet.part_moves GROUP BY 1) m ON m.part_id = p.id
  LEFT JOIN (SELECT wp.part_id, sum(wp.qty) qty FROM fleet.work_order_parts wp
               JOIN fleet.work_orders o ON o.id = wp.order_id AND o.closed_at IS NULL
              WHERE wp.purchase_id IS NULL GROUP BY 1) r ON r.part_id = p.id
 WHERE p.archived_at IS NULL;

-- Svaki trošak jednom. Dijelovi po nalogu su u servisu, pa se nabavka za nalog ovdje ne broji ponovo.
CREATE VIEW fleet.v_costs AS
SELECT vehicle_id, fueled_at AS at, 'gorivo' AS kind, total AS amount
  FROM fleet.fuel_entries WHERE deleted_at IS NULL AND total IS NOT NULL
UNION ALL SELECT vehicle_id, performed_on::timestamptz, 'dijelovi', parts_cost FROM fleet.service_records WHERE deleted_at IS NULL AND parts_cost > 0
UNION ALL SELECT vehicle_id, performed_on::timestamptz, 'servis', labor_cost FROM fleet.service_records WHERE deleted_at IS NULL AND labor_cost > 0
UNION ALL SELECT vehicle_id, created_at, 'registracije', cost FROM fleet.documents WHERE vehicle_id IS NOT NULL AND cost > 0
UNION ALL SELECT vehicle_id, created_at, 'gume', cost FROM fleet.tyre_events WHERE cost > 0
UNION ALL SELECT vehicle_id, arrived_at, 'gume', price_total FROM fleet.purchases
           WHERE purpose = 'gume' AND order_id IS NULL AND arrived_at IS NOT NULL AND price_total > 0;
COMMIT;
