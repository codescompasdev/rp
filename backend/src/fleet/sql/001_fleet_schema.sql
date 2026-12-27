-- Fleet modul: kompletna šema baze (PostgreSQL 16+)
-- Sve je u zasebnoj šemi "fleet" i ne dira nijednu postojeću tabelu ERP-a.
-- Vrijeme se čuva u UTC (timestamptz), a prikazuje u zoni Europe/Sarajevo.

BEGIN;

CREATE SCHEMA IF NOT EXISTS fleet;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- Šifarnici
-- ---------------------------------------------------------------------------

CREATE TABLE fleet.settings (
  id                    boolean PRIMARY KEY DEFAULT true CHECK (id),
  timezone              text    NOT NULL DEFAULT 'Europe/Sarajevo',
  currency              text    NOT NULL DEFAULT 'BAM',
  speed_limit_kmh       int     NOT NULL DEFAULT 90 CHECK (speed_limit_kmh BETWEEN 20 AND 200),
  stop_min_seconds      int     NOT NULL DEFAULT 300,
  signal_lost_minutes   int     NOT NULL DEFAULT 10,
  max_shift_hours       int     NOT NULL DEFAULT 16,
  odometer_diff_pct     numeric(5,2) NOT NULL DEFAULT 10,
  fuel_deviation_pct    numeric(5,2) NOT NULL DEFAULT 25,
  gps_retention_months  int     NOT NULL DEFAULT 6 CHECK (gps_retention_months >= 1),
  privacy_notice_version int    NOT NULL DEFAULT 1,
  privacy_notice_text   text    NOT NULL DEFAULT '',
  updated_at            timestamptz NOT NULL DEFAULT now()
);
INSERT INTO fleet.settings DEFAULT VALUES;

CREATE TABLE fleet.vehicles (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             text NOT NULL,
  make             text NOT NULL,
  model            text,
  plate            text NOT NULL CHECK (plate = upper(btrim(plate)) AND plate <> ''),
  vin              text CHECK (vin IS NULL OR length(vin) = 17),
  year             int  CHECK (year IS NULL OR year BETWEEN 1960 AND 2100),
  category         text NOT NULL DEFAULT 'kamion'
                     CHECK (category IN ('kamion','hladnjaca','cisterna','kombi','putnicko','prikolica','ostalo')),
  fuel_kind        text NOT NULL DEFAULT 'dizel' CHECK (fuel_kind IN ('dizel','benzin','plin','struja')),
  tank_l           numeric(7,1) CHECK (tank_l IS NULL OR tank_l > 0),
  gross_weight_kg  int CHECK (gross_weight_kg IS NULL OR gross_weight_kg > 0),
  norm_l_100km     numeric(5,1) CHECK (norm_l_100km IS NULL OR norm_l_100km > 0),
  status           text NOT NULL DEFAULT 'aktivno' CHECK (status IN ('aktivno','na_servisu','van_upotrebe')),
  photo_key        text,
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  archived_at      timestamptz
);
CREATE UNIQUE INDEX vehicles_plate_active ON fleet.vehicles (plate) WHERE archived_at IS NULL;

CREATE TABLE fleet.drivers (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  erp_user_id         text UNIQUE,          -- ID korisnika iz postojećeg ERP-a, bez FK
  full_name           text NOT NULL,
  phone               text,
  licence_no          text,
  licence_categories  text[] NOT NULL DEFAULT '{}',
  active              boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  archived_at         timestamptz
);

-- Dokaz da je vozač obaviješten o praćenju, po verziji obavještenja
CREATE TABLE fleet.privacy_acks (
  driver_id       bigint NOT NULL REFERENCES fleet.drivers(id),
  notice_version  int NOT NULL,
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (driver_id, notice_version)
);

-- Telefon vozača. Token je trajan po uređaju i u bazi stoji samo njegov SHA-256.
CREATE TABLE fleet.devices (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  driver_id      bigint NOT NULL REFERENCES fleet.drivers(id),
  kind           text   NOT NULL CHECK (kind IN ('android_app','traccar','web','hardver')),
  label          text,
  token_sha256   bytea  NOT NULL UNIQUE CHECK (octet_length(token_sha256) = 32),
  last_seen_at   timestamptz,
  last_battery   smallint CHECK (last_battery IS NULL OR last_battery BETWEEN 0 AND 100),
  created_at     timestamptz NOT NULL DEFAULT now(),
  revoked_at     timestamptz
);
CREATE INDEX devices_driver ON fleet.devices (driver_id) WHERE revoked_at IS NULL;

-- Poznata mjesta (firma, kupci, servis, pumpe) da stajanja imaju ime
CREATE TABLE fleet.places (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name      text NOT NULL,
  kind      text NOT NULL DEFAULT 'kupac' CHECK (kind IN ('baza','kupac','servis','pumpa','ostalo')),
  lat       double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon       double precision NOT NULL CHECK (lon BETWEEN -180 AND 180),
  radius_m  int NOT NULL DEFAULT 150 CHECK (radius_m BETWEEN 20 AND 5000),
  archived_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Smjene: ko je kad vozio koji kamion
-- ---------------------------------------------------------------------------

CREATE TABLE fleet.shifts (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id         bigint NOT NULL REFERENCES fleet.vehicles(id),
  driver_id          bigint NOT NULL REFERENCES fleet.drivers(id),
  device_id          bigint REFERENCES fleet.devices(id),
  status             text NOT NULL DEFAULT 'otvorena'
                       CHECK (status IN ('otvorena','zatvorena','auto_zatvorena')),
  started_at         timestamptz NOT NULL DEFAULT now(),
  ended_at           timestamptz,
  start_odometer_km  numeric(9,1) NOT NULL CHECK (start_odometer_km >= 0),
  end_odometer_km    numeric(9,1),
  start_photo_key    text,
  end_photo_key      text,
  close_reason       text,
  note               text,

  -- Izračunato iz GPS tačaka (lib/trip-stats.ts)
  gps_distance_m     int,
  gap_distance_m     int,          -- procijenjeno pravom linijom dok nije bilo signala
  moving_s           int,
  stopped_s          int,
  gap_s              int,
  avg_moving_kmh     numeric(5,1),
  max_kmh            numeric(5,1),
  overspeed_s        int,
  point_count        int NOT NULL DEFAULT 0,
  track              jsonb,        -- pojednostavljena ruta; ostaje i kad se sirove tačke obrišu
  stats_version      int,
  stats_at           timestamptz,

  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_at IS NULL OR ended_at >= started_at),
  CHECK ((status = 'otvorena') = (ended_at IS NULL)),
  CHECK (end_odometer_km IS NULL OR end_odometer_km >= start_odometer_km),
  -- Baza garantuje: jedan kamion ne mogu istovremeno voziti dvojica,
  -- a jedan vozač ne može istovremeno voziti dva kamiona.
  CONSTRAINT shifts_vehicle_no_overlap EXCLUDE USING gist
    (vehicle_id WITH =, tstzrange(started_at, ended_at) WITH &&),
  CONSTRAINT shifts_driver_no_overlap EXCLUDE USING gist
    (driver_id WITH =, tstzrange(started_at, ended_at) WITH &&)
);
CREATE INDEX shifts_vehicle_time ON fleet.shifts (vehicle_id, started_at DESC);
CREATE INDEX shifts_driver_time  ON fleet.shifts (driver_id, started_at DESC);
CREATE INDEX shifts_open         ON fleet.shifts (started_at) WHERE ended_at IS NULL;

CREATE TABLE fleet.shift_stops (
  shift_id    bigint NOT NULL REFERENCES fleet.shifts(id) ON DELETE CASCADE,
  seq         int    NOT NULL,
  started_at  timestamptz NOT NULL,
  ended_at    timestamptz NOT NULL,
  lat         double precision NOT NULL,
  lon         double precision NOT NULL,
  place_id    bigint REFERENCES fleet.places(id),
  address     text,
  PRIMARY KEY (shift_id, seq),
  CHECK (ended_at >= started_at)
);

-- ---------------------------------------------------------------------------
-- GPS tačke: mjesečne particije
-- ---------------------------------------------------------------------------

CREATE TABLE fleet.gps_points (
  shift_id     bigint NOT NULL,
  recorded_at  timestamptz NOT NULL,          -- vrijeme sa telefona
  lat          double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon          double precision NOT NULL CHECK (lon BETWEEN -180 AND 180),
  speed_mps    real CHECK (speed_mps IS NULL OR speed_mps >= 0),
  accuracy_m   real CHECK (accuracy_m IS NULL OR accuracy_m >= 0),
  bearing      smallint CHECK (bearing IS NULL OR bearing BETWEEN 0 AND 360),
  battery      smallint CHECK (battery IS NULL OR battery BETWEEN 0 AND 100),
  is_mock      boolean NOT NULL DEFAULT false,
  PRIMARY KEY (shift_id, recorded_at)         -- ista tačka poslana dvaput upisuje se jednom
) PARTITION BY RANGE (recorded_at);

CREATE FUNCTION fleet.ensure_gps_partitions(p_months_ahead int DEFAULT 2)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  m date;
BEGIN
  FOR m IN
    SELECT generate_series(
      date_trunc('month', now() AT TIME ZONE 'UTC') - interval '1 month',
      date_trunc('month', now() AT TIME ZONE 'UTC') + make_interval(months => p_months_ahead),
      interval '1 month')::date
  LOOP
    EXECUTE format(
      'CREATE TABLE IF NOT EXISTS fleet.%I PARTITION OF fleet.gps_points FOR VALUES FROM (%L) TO (%L)',
      'gps_points_' || to_char(m, 'YYYYMM'),
      to_char(m, 'YYYY-MM-DD') || ' 00:00:00+00',
      to_char(m + interval '1 month', 'YYYY-MM-DD') || ' 00:00:00+00');
  END LOOP;
END $$;

-- Briše sirove tačke starije od podešenog roka. Sažetak i ruta smjene ostaju.
CREATE FUNCTION fleet.drop_old_gps_partitions()
RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  cutoff text;
  r record;
  n int := 0;
BEGIN
  SELECT 'gps_points_' || to_char(
           date_trunc('month', now() AT TIME ZONE 'UTC') - make_interval(months => gps_retention_months),
           'YYYYMM')
    INTO cutoff FROM fleet.settings;
  FOR r IN
    SELECT c.relname FROM pg_inherits i
      JOIN pg_class c ON c.oid = i.inhrelid
      JOIN pg_class p ON p.oid = i.inhparent
      JOIN pg_namespace ns ON ns.oid = p.relnamespace
     WHERE ns.nspname = 'fleet' AND p.relname = 'gps_points' AND c.relname < cutoff
  LOOP
    EXECUTE format('DROP TABLE fleet.%I', r.relname);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

SELECT fleet.ensure_gps_partitions(2);

-- Jedan red po vozilu za mapu uživo
CREATE TABLE fleet.vehicle_live (
  vehicle_id   bigint PRIMARY KEY REFERENCES fleet.vehicles(id),
  shift_id     bigint NOT NULL REFERENCES fleet.shifts(id) ON DELETE CASCADE,
  driver_id    bigint NOT NULL REFERENCES fleet.drivers(id),
  lat          double precision NOT NULL,
  lon          double precision NOT NULL,
  speed_mps    real,
  bearing      smallint,
  battery      smallint,
  recorded_at  timestamptz NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Gorivo
-- ---------------------------------------------------------------------------

CREATE TABLE fleet.fuel_entries (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id      bigint NOT NULL REFERENCES fleet.vehicles(id),
  driver_id       bigint NOT NULL REFERENCES fleet.drivers(id),   -- ko je sipao
  shift_id        bigint REFERENCES fleet.shifts(id),
  fueled_at       timestamptz NOT NULL,
  kind            text NOT NULL DEFAULT 'gorivo' CHECK (kind IN ('gorivo','adblue')),
  liters          numeric(7,2) NOT NULL CHECK (liters > 0),
  unit_price      numeric(8,3) CHECK (unit_price IS NULL OR unit_price >= 0),
  total           numeric(10,2) CHECK (total IS NULL OR total >= 0),
  odometer_km     numeric(9,1) NOT NULL CHECK (odometer_km >= 0),
  full_tank       boolean NOT NULL,
  station         text,
  payment         text CHECK (payment IS NULL OR payment IN ('kartica_firme','gotovina','interna_pumpa','ostalo')),
  receipt_no      text,
  receipt_key     text,
  lat             double precision,
  lon             double precision,
  review_status   text NOT NULL DEFAULT 'u_redu' CHECK (review_status IN ('u_redu','provjeriti','odobreno')),
  review_reason   text,
  client_uuid     uuid UNIQUE,                 -- sprečava dupli unos kad mreža pukne
  created_by      text NOT NULL,               -- ERP korisnik koji je unio
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);
CREATE INDEX fuel_vehicle_time ON fleet.fuel_entries (vehicle_id, fueled_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX fuel_driver_time  ON fleet.fuel_entries (driver_id, fueled_at DESC) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- Kilometraža: jedna istorija za sve izvore
-- ---------------------------------------------------------------------------

CREATE TABLE fleet.odometer_readings (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id  bigint NOT NULL REFERENCES fleet.vehicles(id),
  read_at     timestamptz NOT NULL,
  km          numeric(9,1) NOT NULL CHECK (km >= 0),
  source      text NOT NULL CHECK (source IN ('pocetno','smjena_pocetak','smjena_kraj','gorivo','servis','rucno')),
  ref_id      bigint,
  created_by  text NOT NULL,
  voided_at   timestamptz
);
CREATE INDEX odo_vehicle_time ON fleet.odometer_readings (vehicle_id, read_at DESC, km DESC) WHERE voided_at IS NULL;

-- ---------------------------------------------------------------------------
-- Servisi, intervali, kvarovi, dokumenti
-- ---------------------------------------------------------------------------

CREATE TABLE fleet.service_plans (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id       bigint NOT NULL REFERENCES fleet.vehicles(id),
  name             text NOT NULL,
  interval_km      int CHECK (interval_km IS NULL OR interval_km > 0),
  interval_months  int CHECK (interval_months IS NULL OR interval_months > 0),
  baseline_km      numeric(9,1) NOT NULL,      -- stanje kad je plan uveden
  baseline_on      date NOT NULL,
  warn_km          int NOT NULL DEFAULT 1500 CHECK (warn_km >= 0),
  warn_days        int NOT NULL DEFAULT 30 CHECK (warn_days >= 0),
  active           boolean NOT NULL DEFAULT true,
  CHECK (interval_km IS NOT NULL OR interval_months IS NOT NULL)
);
CREATE UNIQUE INDEX service_plans_name ON fleet.service_plans (vehicle_id, lower(name)) WHERE active;

CREATE TABLE fleet.defects (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id   bigint NOT NULL REFERENCES fleet.vehicles(id),
  driver_id    bigint REFERENCES fleet.drivers(id),
  shift_id     bigint REFERENCES fleet.shifts(id),
  description  text NOT NULL,
  severity     text NOT NULL DEFAULT 'srednje' CHECK (severity IN ('nisko','srednje','ne_voziti')),
  photo_key    text,
  status       text NOT NULL DEFAULT 'prijavljen' CHECK (status IN ('prijavljen','u_radu','rijesen')),
  reported_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz,
  CHECK ((status = 'rijesen') = (resolved_at IS NOT NULL))
);
CREATE INDEX defects_open ON fleet.defects (vehicle_id) WHERE status <> 'rijesen';

CREATE TABLE fleet.service_records (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id     bigint NOT NULL REFERENCES fleet.vehicles(id),
  performed_on   date NOT NULL,
  odometer_km    numeric(9,1) NOT NULL CHECK (odometer_km >= 0),
  kind           text NOT NULL CHECK (kind IN ('redovni','kvar','gume','registracija','ostalo')),
  workshop       text,
  description    text NOT NULL,
  parts_cost     numeric(10,2) NOT NULL DEFAULT 0 CHECK (parts_cost >= 0),
  labor_cost     numeric(10,2) NOT NULL DEFAULT 0 CHECK (labor_cost >= 0),
  total_cost     numeric(10,2) GENERATED ALWAYS AS (parts_cost + labor_cost) STORED,
  document_key   text,
  created_by     text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  deleted_at     timestamptz
);
CREATE INDEX service_vehicle_time ON fleet.service_records (vehicle_id, performed_on DESC) WHERE deleted_at IS NULL;

-- Jedan servis može zatvoriti više planova i više kvarova
CREATE TABLE fleet.service_record_plans (
  record_id  bigint NOT NULL REFERENCES fleet.service_records(id) ON DELETE CASCADE,
  plan_id    bigint NOT NULL REFERENCES fleet.service_plans(id),
  PRIMARY KEY (record_id, plan_id)
);
CREATE INDEX service_record_plans_plan ON fleet.service_record_plans (plan_id);
CREATE TABLE fleet.service_record_defects (
  record_id  bigint NOT NULL REFERENCES fleet.service_records(id) ON DELETE CASCADE,
  defect_id  bigint NOT NULL REFERENCES fleet.defects(id),
  PRIMARY KEY (record_id, defect_id)
);

-- Dokumenti sa rokom: registracija, osiguranje, tehnički, tahograf, vozačka...
CREATE TABLE fleet.documents (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id   bigint REFERENCES fleet.vehicles(id),
  driver_id    bigint REFERENCES fleet.drivers(id),
  kind         text NOT NULL,
  number       text,
  valid_until  date NOT NULL,
  warn_days    int NOT NULL DEFAULT 30 CHECK (warn_days >= 0),
  file_key     text,
  replaced_at  timestamptz,
  CHECK (num_nonnulls(vehicle_id, driver_id) = 1)
);
CREATE INDEX documents_due ON fleet.documents (valid_until) WHERE replaced_at IS NULL;

-- ---------------------------------------------------------------------------
-- Upozorenja i dnevnik izmjena
-- ---------------------------------------------------------------------------

CREATE TABLE fleet.alerts (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind         text NOT NULL,
  severity     text NOT NULL CHECK (severity IN ('info','upozorenje','hitno')),
  vehicle_id   bigint REFERENCES fleet.vehicles(id),
  driver_id    bigint REFERENCES fleet.drivers(id),
  shift_id     bigint REFERENCES fleet.shifts(id) ON DELETE CASCADE,
  message      text NOT NULL,
  dedupe_key   text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz,
  resolved_by  text
);
CREATE UNIQUE INDEX alerts_open_once ON fleet.alerts (dedupe_key) WHERE resolved_at IS NULL;

CREATE TABLE fleet.audit_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  actor      text NOT NULL,
  action     text NOT NULL,        -- npr. fuel.update, shift.force_close, track.view
  entity     text NOT NULL,
  entity_id  bigint,
  before     jsonb,
  after      jsonb
);
CREATE INDEX audit_entity ON fleet.audit_log (entity, entity_id, at DESC);

-- ---------------------------------------------------------------------------
-- Pogledi: sva računica na jednom mjestu
-- ---------------------------------------------------------------------------

CREATE VIEW fleet.v_vehicle_odometer AS
SELECT DISTINCT ON (vehicle_id) vehicle_id, km, read_at, source
  FROM fleet.odometer_readings
 WHERE voided_at IS NULL
 ORDER BY vehicle_id, read_at DESC, km DESC;

-- Potrošnja od punog do punog rezervoara: sva sipanja poslije prošlog punog
-- do ovog punog, podijeljena sa pređenim kilometrima.
CREATE VIEW fleet.v_fuel_consumption AS
WITH e AS (
  SELECT f.*,
         count(*) FILTER (WHERE full_tank) OVER (
           PARTITION BY vehicle_id ORDER BY odometer_km, fueled_at, id
           ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS grp
    FROM fleet.fuel_entries f
   WHERE deleted_at IS NULL AND kind = 'gorivo'
), g AS (
  SELECT vehicle_id, grp,
         sum(liters) AS liters,
         sum(total)  AS total,
         max(odometer_km) FILTER (WHERE full_tank) AS end_km,
         max(fueled_at)   FILTER (WHERE full_tank) AS end_at,
         max(id)          FILTER (WHERE full_tank) AS entry_id
    FROM e GROUP BY vehicle_id, grp
), s AS (
  SELECT g.*,
         lag(end_km) OVER (PARTITION BY vehicle_id ORDER BY grp) AS start_km,
         lag(end_at) OVER (PARTITION BY vehicle_id ORDER BY grp) AS start_at
    FROM g WHERE end_km IS NOT NULL
)
SELECT vehicle_id, entry_id, start_at, end_at, start_km, end_km,
       end_km - start_km AS km, liters, total,
       round(liters * 100 / nullif(end_km - start_km, 0), 1) AS l_100km,
       round(total / nullif(end_km - start_km, 0), 3)        AS cost_per_km
  FROM s WHERE start_km IS NOT NULL;

CREATE VIEW fleet.v_service_status AS
WITH last AS (
  SELECT p.id AS plan_id,
         greatest(p.baseline_km, max(r.odometer_km)) AS last_km,
         greatest(p.baseline_on, max(r.performed_on)) AS last_on
    FROM fleet.service_plans p
    LEFT JOIN fleet.service_record_plans rp ON rp.plan_id = p.id
    LEFT JOIN fleet.service_records r ON r.id = rp.record_id AND r.deleted_at IS NULL
   WHERE p.active
   GROUP BY p.id
), calc AS (
  SELECT p.id AS plan_id, p.vehicle_id, p.name, p.warn_km, p.warn_days,
         l.last_km, l.last_on, o.km AS current_km,
         l.last_km + p.interval_km AS due_km,
         (l.last_on + make_interval(months => p.interval_months))::date AS due_on,
         l.last_km + p.interval_km - o.km AS km_left,
         (l.last_on + make_interval(months => p.interval_months))::date
           - (now() AT TIME ZONE (SELECT timezone FROM fleet.settings))::date AS days_left
    FROM fleet.service_plans p
    JOIN last l ON l.plan_id = p.id
    LEFT JOIN fleet.v_vehicle_odometer o ON o.vehicle_id = p.vehicle_id
)
SELECT *,
       CASE WHEN km_left <= 0 OR days_left <= 0 THEN 'kasni'
            WHEN km_left <= warn_km OR days_left <= warn_days THEN 'uskoro'
            ELSE 'u_redu' END AS status
  FROM calc;

CREATE VIEW fleet.v_document_status AS
SELECT d.*,
       d.valid_until - (now() AT TIME ZONE (SELECT timezone FROM fleet.settings))::date AS days_left,
       CASE WHEN d.valid_until < (now() AT TIME ZONE (SELECT timezone FROM fleet.settings))::date THEN 'isteklo'
            WHEN d.valid_until - (now() AT TIME ZONE (SELECT timezone FROM fleet.settings))::date <= d.warn_days THEN 'uskoro'
            ELSE 'u_redu' END AS status
  FROM fleet.documents d WHERE d.replaced_at IS NULL;

-- Kamion -> lista vozača sa ukupnim kilometrima (prvi klik u kartonu vozila).
-- Kilometri: razlika brojčanika kad postoji, inače GPS.
CREATE VIEW fleet.v_vehicle_drivers AS
SELECT s.vehicle_id, s.driver_id, d.full_name,
       count(*)              AS shifts,
       min(s.started_at)     AS first_at,
       max(s.started_at)     AS last_at,
       round(sum(coalesce(s.end_odometer_km - s.start_odometer_km,
                          (coalesce(s.gps_distance_m,0) + coalesce(s.gap_distance_m,0)) / 1000.0)), 1) AS km,
       sum(s.moving_s)       AS moving_s
  FROM fleet.shifts s
  JOIN fleet.drivers d ON d.id = s.driver_id
 WHERE s.ended_at IS NOT NULL
 GROUP BY s.vehicle_id, s.driver_id, d.full_name;

COMMIT;
