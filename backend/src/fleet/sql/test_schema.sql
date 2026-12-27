-- Provjera šeme. Pokreni na PRAZNOJ probnoj bazi poslije 001_fleet_schema.sql:
--   psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/test_schema.sql
-- Na kraju sve poništava (ROLLBACK), a ispisuje "SVE PROVJERE PROSLE".
BEGIN;
DO $$
DECLARE v1 bigint; v2 bigint; d1 bigint; d2 bigint; s1 bigint; p1 bigint; p2 bigint; r1 bigint; x record; n int;
BEGIN
  INSERT INTO fleet.vehicles(name,make,plate,tank_l) VALUES ('MAN T66','MAN','T66-T-665',400) RETURNING id INTO v1;
  INSERT INTO fleet.vehicles(name,make,plate) VALUES ('Probni 2','Iveco','A00-A-000') RETURNING id INTO v2;
  INSERT INTO fleet.drivers(full_name) VALUES ('Vozač Jedan') RETURNING id INTO d1;
  INSERT INTO fleet.drivers(full_name) VALUES ('Vozač Dva') RETURNING id INTO d2;

  -- 1. Tablice moraju biti jedinstvene
  BEGIN
    INSERT INTO fleet.vehicles(name,make,plate) VALUES ('Dupli','MAN','T66-T-665');
    RAISE EXCEPTION 'PALO: duple tablice prošle';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- 2. Dva vozača ne mogu imati isti kamion u isto vrijeme
  INSERT INTO fleet.shifts(vehicle_id,driver_id,started_at,start_odometer_km)
    VALUES (v1,d1,now()-interval '3 hours',1000) RETURNING id INTO s1;
  BEGIN
    INSERT INTO fleet.shifts(vehicle_id,driver_id,start_odometer_km) VALUES (v1,d2,1000);
    RAISE EXCEPTION 'PALO: dvije otvorene smjene na istom kamionu';
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  -- 3. Jedan vozač ne može imati dvije otvorene smjene
  BEGIN
    INSERT INTO fleet.shifts(vehicle_id,driver_id,start_odometer_km) VALUES (v2,d1,1);
    RAISE EXCEPTION 'PALO: vozač u dvije smjene';
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  -- 4. Krajnja kilometraža ne može biti manja od početne
  BEGIN
    UPDATE fleet.shifts SET status='zatvorena', ended_at=now(), end_odometer_km=999 WHERE id=s1;
    RAISE EXCEPTION 'PALO: kilometraža unazad';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- 5. Poslije zatvaranja drugi vozač može odmah preuzeti kamion
  UPDATE fleet.shifts SET status='zatvorena', ended_at=now(), end_odometer_km=1150.5,
         gps_distance_m=149000, moving_s=9000 WHERE id=s1;
  INSERT INTO fleet.shifts(vehicle_id,driver_id,started_at,start_odometer_km) VALUES (v1,d2,now(),1150.5);
  SELECT * INTO x FROM fleet.v_vehicle_drivers WHERE vehicle_id=v1 AND driver_id=d1;
  ASSERT x.km = 150.5 AND x.shifts = 1, 'PALO: v_vehicle_drivers ' || x.km;

  -- 6. Ista GPS tačka dvaput = jedan red
  INSERT INTO fleet.gps_points(shift_id,recorded_at,lat,lon) VALUES (s1,now(),43.8169,18.5695) ON CONFLICT DO NOTHING;
  INSERT INTO fleet.gps_points(shift_id,recorded_at,lat,lon) VALUES (s1,now(),43.8169,18.5695) ON CONFLICT DO NOTHING;
  SELECT count(*) INTO n FROM fleet.gps_points WHERE shift_id=s1;
  ASSERT n = 1, 'PALO: dupla GPS tačka';

  -- 7. Potrošnja: puni na 1000 km, dolijeva 50 l, puni 100 l na 1500 km => 150 l / 500 km = 30 l/100
  INSERT INTO fleet.fuel_entries(vehicle_id,driver_id,fueled_at,liters,total,odometer_km,full_tank,created_by) VALUES
    (v1,d1,now()-interval '9 days',300,750,1000,true,'test'),
    (v1,d1,now()-interval '7 days', 50,125,1200,false,'test'),
    (v1,d2,now()-interval '5 days',100,250,1500,true,'test'),
    (v1,d2,now()-interval '3 days', 60,150,1700,true,'test'),
    (v1,d2,now()-interval '1 days', 20, 50,1750,false,'test');
  INSERT INTO fleet.fuel_entries(vehicle_id,driver_id,fueled_at,kind,liters,odometer_km,full_tank,created_by)
    VALUES (v1,d1,now()-interval '6 days','adblue',20,1300,true,'test');
  SELECT count(*) INTO n FROM fleet.v_fuel_consumption WHERE vehicle_id=v1;
  ASSERT n = 2, 'PALO: broj obračuna goriva ' || n;
  SELECT * INTO x FROM fleet.v_fuel_consumption WHERE vehicle_id=v1 AND end_km=1500;
  ASSERT x.l_100km = 30.0 AND x.liters = 150 AND x.cost_per_km = 0.750, 'PALO: potrošnja ' || x.l_100km;
  SELECT * INTO x FROM fleet.v_fuel_consumption WHERE vehicle_id=v1 AND end_km=1700;
  ASSERT x.l_100km = 30.0, 'PALO: druga potrošnja ' || x.l_100km;

  -- 8. Servis: interval 20.000 km, zadnji na 100.000, sada 119.000, upozorenje na 1.500
  INSERT INTO fleet.odometer_readings(vehicle_id,read_at,km,source,created_by)
    VALUES (v2,now()-interval '1 hour',119000,'rucno','test');
  INSERT INTO fleet.service_plans(vehicle_id,name,interval_km,interval_months,baseline_km,baseline_on)
    VALUES (v2,'Mali servis',20000,12,100000,current_date-30) RETURNING id INTO p1;
  INSERT INTO fleet.service_plans(vehicle_id,name,interval_months,baseline_km,baseline_on)
    VALUES (v2,'Baždarenje',6,100000,current_date-400) RETURNING id INTO p2;
  SELECT * INTO x FROM fleet.v_service_status WHERE plan_id=p1;
  ASSERT x.status='uskoro' AND x.km_left=1000 AND x.due_km=120000, 'PALO: servis uskoro ' || x.status;
  SELECT * INTO x FROM fleet.v_service_status WHERE plan_id=p2;
  ASSERT x.status='kasni', 'PALO: servis po vremenu ' || x.status;
  INSERT INTO fleet.odometer_readings(vehicle_id,read_at,km,source,created_by) VALUES (v2,now(),120500,'rucno','test');
  SELECT * INTO x FROM fleet.v_service_status WHERE plan_id=p1;
  ASSERT x.status='kasni', 'PALO: servis kasni ' || x.status;

  -- 9. Urađen servis zatvara oba plana; brisanje servisa vraća rok
  INSERT INTO fleet.service_records(vehicle_id,performed_on,odometer_km,kind,description,parts_cost,labor_cost,created_by)
    VALUES (v2,current_date,120500,'redovni','Ulje i filteri',320,80,'test') RETURNING id INTO r1;
  INSERT INTO fleet.service_record_plans VALUES (r1,p1),(r1,p2);
  SELECT * INTO x FROM fleet.v_service_status WHERE plan_id=p1;
  ASSERT x.status='u_redu' AND x.due_km=140500, 'PALO: servis poslije rada ' || x.status;
  SELECT total_cost INTO x FROM fleet.service_records WHERE id=r1;
  ASSERT x.total_cost = 400, 'PALO: trošak servisa';
  UPDATE fleet.service_records SET deleted_at=now() WHERE id=r1;
  SELECT * INTO x FROM fleet.v_service_status WHERE plan_id=p1;
  ASSERT x.status='kasni', 'PALO: poništen servis i dalje važi';

  -- 10. Dokumenti
  INSERT INTO fleet.documents(vehicle_id,kind,valid_until) VALUES
    (v1,'registracija',current_date+10),(v1,'osiguranje',current_date-1),(v1,'tehnicki',current_date+200);
  SELECT count(*) INTO n FROM fleet.v_document_status WHERE vehicle_id=v1 AND status IN ('uskoro','isteklo');
  ASSERT n = 2, 'PALO: rokovi dokumenata ' || n;
  BEGIN
    INSERT INTO fleet.documents(vehicle_id,driver_id,kind,valid_until) VALUES (v1,d1,'x',current_date);
    RAISE EXCEPTION 'PALO: dokument i za vozilo i za vozača';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- 11. Jedno otvoreno upozorenje po ključu
  INSERT INTO fleet.alerts(kind,severity,vehicle_id,message,dedupe_key) VALUES ('servis','hitno',v2,'x','servis:1');
  BEGIN
    INSERT INTO fleet.alerts(kind,severity,vehicle_id,message,dedupe_key) VALUES ('servis','hitno',v2,'x','servis:1');
    RAISE EXCEPTION 'PALO: duplo upozorenje';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- 12. Particije: mogu se ponovo pozvati, stare se brišu, nove ostaju
  PERFORM fleet.ensure_gps_partitions(2);
  EXECUTE 'CREATE TABLE fleet.gps_points_202001 PARTITION OF fleet.gps_points FOR VALUES FROM (''2020-01-01+00'') TO (''2020-02-01+00'')';
  ASSERT fleet.drop_old_gps_partitions() = 1, 'PALO: brisanje starih particija';
  SELECT count(*) INTO n FROM fleet.gps_points WHERE shift_id=s1;
  ASSERT n = 1, 'PALO: obrisane svježe tačke';
  RAISE NOTICE 'SVE PROVJERE PROSLE';
END $$;
ROLLBACK;
