-- Upis jedne GPS tačke. $1 = sha256(token), ostalo su podaci tačke (brzina u m/s).
-- Smjenu određuje baza po vremenu tačke, pa i zakašnjele tačke iz zone bez signala
-- dođu na pravo mjesto, a sve van smjene se odbacuje i nigdje ne čuva.
-- Vraća: device_ok (false = nepoznat ili opozvan token), stored (true = nova tačka).
WITH dev AS (
  UPDATE fleet.devices
     SET last_seen_at = now(), last_battery = coalesce($9::smallint, last_battery)
   WHERE token_sha256 = $1::bytea AND revoked_at IS NULL
  RETURNING id, driver_id
), sh AS (
  SELECT s.id, s.vehicle_id, s.driver_id
    FROM fleet.shifts s JOIN dev ON dev.driver_id = s.driver_id
   WHERE $2::timestamptz >= s.started_at
     AND $2::timestamptz <= coalesce(s.ended_at, now() + interval '2 minutes')
   ORDER BY s.started_at DESC LIMIT 1
), ins AS (
  INSERT INTO fleet.gps_points
    (shift_id, recorded_at, lat, lon, speed_mps, accuracy_m, bearing, battery, is_mock)
  SELECT id, $2, $3::float8, $4::float8, $5::real, $6::real, $7::smallint, $9::smallint, coalesce($8::boolean, false)
    FROM sh
  ON CONFLICT DO NOTHING
  RETURNING shift_id
), live AS (
  INSERT INTO fleet.vehicle_live AS l
    (vehicle_id, shift_id, driver_id, lat, lon, speed_mps, bearing, battery, recorded_at)
  SELECT sh.vehicle_id, sh.id, sh.driver_id, $3, $4, $5, $7, $9, $2
    FROM sh JOIN ins ON ins.shift_id = sh.id
   WHERE coalesce($6::real, 0) <= 50
  ON CONFLICT (vehicle_id) DO UPDATE SET
    shift_id = excluded.shift_id, driver_id = excluded.driver_id, lat = excluded.lat, lon = excluded.lon,
    speed_mps = excluded.speed_mps, bearing = excluded.bearing, battery = excluded.battery,
    recorded_at = excluded.recorded_at, received_at = now()
   WHERE l.recorded_at < excluded.recorded_at
)
SELECT EXISTS (SELECT 1 FROM dev) AS device_ok, EXISTS (SELECT 1 FROM ins) AS stored;
