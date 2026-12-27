import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';
import { resolve } from 'path';
import { mkdirSync } from 'fs';

const dbPath = process.env.DB_PATH ?? resolve(process.cwd(), 'data/armory.db');
mkdirSync(resolve(dbPath, '..'), { recursive: true });

const sqlite = new Database(dbPath);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

// Auto-migrate on every startup — idempotent, safe to run repeatedly
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS firearms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    make TEXT NOT NULL,
    model TEXT NOT NULL,
    caliber TEXT NOT NULL,
    serial TEXT,
    no_serial INTEGER NOT NULL DEFAULT 0,
    nsn TEXT,
    generation TEXT,
    type TEXT NOT NULL,
    purchase_date TEXT,
    purchase_price REAL,
    notes TEXT,
    photo_path TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS firearm_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    firearm_id INTEGER NOT NULL REFERENCES firearms(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    caption TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS gear (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT 'pcs',
    low_stock_threshold INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS ammo_purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ammo_id INTEGER NOT NULL REFERENCES ammo_inventory(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    total_cost REAL,
    source TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS accessories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    firearm_id INTEGER REFERENCES firearms(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    make TEXT,
    model TEXT,
    notes TEXT,
    purchase_date TEXT,
    purchase_price REAL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS maintenance_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    firearm_id INTEGER NOT NULL REFERENCES firearms(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    type TEXT NOT NULL,
    notes TEXT NOT NULL,
    round_count INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS ammo_inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    caliber TEXT NOT NULL,
    brand TEXT NOT NULL,
    grain INTEGER,
    type TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
    cost_per_round REAL,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS range_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    location TEXT,
    duration_minutes INTEGER,
    weather TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS session_firearms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES range_sessions(id) ON DELETE CASCADE,
    firearm_id INTEGER NOT NULL REFERENCES firearms(id),
    rounds_fired INTEGER NOT NULL DEFAULT 0,
    ammo_id INTEGER REFERENCES ammo_inventory(id)
  );

  CREATE TABLE IF NOT EXISTS magazines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    firearm_id INTEGER NOT NULL REFERENCES firearms(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    capacity INTEGER,
    round_count INTEGER NOT NULL DEFAULT 0,
    spring_interval_rounds INTEGER,
    spring_replaced_date TEXT,
    purchased_date TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS uspsa_matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    date TEXT NOT NULL,
    location TEXT,
    division TEXT,
    match_level TEXT,
    overall_place INTEGER,
    overall_percent REAL,
    points_lost REAL,
    avg_points_lost REAL,
    points_percent REAL,
    total_time REAL,
    count_a INTEGER,
    count_c INTEGER,
    count_d INTEGER,
    count_m INTEGER,
    count_ns INTEGER,
    firearm_id INTEGER REFERENCES firearms(id) ON DELETE SET NULL,
    ammo_id INTEGER REFERENCES ammo_inventory(id) ON DELETE SET NULL,
    rounds_fired INTEGER,
    session_id INTEGER REFERENCES range_sessions(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS uspsa_stages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id INTEGER NOT NULL REFERENCES uspsa_matches(id) ON DELETE CASCADE,
    stage_number INTEGER NOT NULL,
    stage_name TEXT,
    place INTEGER,
    percent REAL,
    points_lost REAL,
    points_percent REAL,
    hit_factor REAL,
    time REAL,
    count_a INTEGER,
    count_c INTEGER,
    count_d INTEGER,
    count_m INTEGER,
    count_ns INTEGER,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS footage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    date TEXT NOT NULL,
    path TEXT,
    external_url TEXT,
    session_id INTEGER REFERENCES range_sessions(id) ON DELETE SET NULL,
    uspsa_match_id INTEGER REFERENCES uspsa_matches(id) ON DELETE SET NULL,
    uspsa_stage_id INTEGER REFERENCES uspsa_stages(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS firearm_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    firearm_id INTEGER NOT NULL REFERENCES firearms(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    path TEXT NOT NULL,
    label TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS drills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES range_sessions(id) ON DELETE CASCADE,
    firearm_id INTEGER REFERENCES firearms(id),
    name TEXT NOT NULL,
    distance TEXT,
    score TEXT,
    notes TEXT,
    target_photo_path TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS session_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    location TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS session_template_firearms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    template_id INTEGER NOT NULL REFERENCES session_templates(id) ON DELETE CASCADE,
    firearm_id INTEGER NOT NULL REFERENCES firearms(id) ON DELETE CASCADE,
    ammo_id INTEGER REFERENCES ammo_inventory(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS training_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS training_plan_drills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_id INTEGER NOT NULL REFERENCES training_plans(id) ON DELETE CASCADE,
    drill_name TEXT NOT NULL,
    target_score TEXT,
    reps INTEGER NOT NULL DEFAULT 1,
    distance TEXT,
    notes TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS training_plan_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_id INTEGER NOT NULL REFERENCES training_plans(id) ON DELETE CASCADE,
    session_id INTEGER REFERENCES range_sessions(id) ON DELETE SET NULL,
    completed_at TEXT NOT NULL,
    notes TEXT
  );

  CREATE TABLE IF NOT EXISTS shot_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER REFERENCES range_sessions(id) ON DELETE SET NULL,
    firearm_id INTEGER REFERENCES firearms(id) ON DELETE SET NULL,
    ammo_id INTEGER REFERENCES ammo_inventory(id) ON DELETE SET NULL,
    date TEXT NOT NULL,
    distance INTEGER,
    distance_unit TEXT NOT NULL DEFAULT 'yards',
    group_size REAL NOT NULL,
    group_unit TEXT NOT NULL DEFAULT 'inches',
    shot_count INTEGER,
    notes TEXT,
    photo_path TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS wish_list (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'firearm',
    make TEXT,
    model TEXT,
    estimated_price REAL,
    priority TEXT NOT NULL DEFAULT 'medium',
    url TEXT,
    notes TEXT,
    acquired INTEGER NOT NULL DEFAULT 0,
    acquired_date TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS dope_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    firearm_id INTEGER NOT NULL REFERENCES firearms(id) ON DELETE CASCADE,
    ammo_id INTEGER REFERENCES ammo_inventory(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    zero_distance INTEGER,
    zero_unit TEXT NOT NULL DEFAULT 'yards',
    muzzle_velocity INTEGER,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS dope_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER NOT NULL REFERENCES dope_cards(id) ON DELETE CASCADE,
    distance INTEGER NOT NULL,
    distance_unit TEXT NOT NULL DEFAULT 'yards',
    elevation_moa REAL,
    elevation_mrad REAL,
    wind_moa REAL,
    wind_mrad REAL,
    notes TEXT
  );

  CREATE TABLE IF NOT EXISTS range_memberships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    location_match TEXT,
    monthly_fee REAL,
    hourly_rate REAL,
    day_rate REAL,
    start_date TEXT NOT NULL,
    end_date TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT 'CURRENT_TIMESTAMP'
  );

  CREATE TABLE IF NOT EXISTS ar_builds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    caliber TEXT,
    gas_system TEXT,
    barrel_length REAL,
    budget REAL,
    status TEXT NOT NULL DEFAULT 'planning',
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT 'CURRENT_TIMESTAMP'
  );

  CREATE TABLE IF NOT EXISTS receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    vendor TEXT,
    total REAL NOT NULL,
    category TEXT NOT NULL DEFAULT 'other',
    photo_path TEXT,
    notes TEXT,
    session_id INTEGER REFERENCES range_sessions(id) ON DELETE SET NULL,
    ammo_purchase_id INTEGER REFERENCES ammo_purchases(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS ar_build_parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    build_id INTEGER NOT NULL REFERENCES ar_builds(id) ON DELETE CASCADE,
    slot TEXT NOT NULL,
    brand TEXT,
    model TEXT,
    price REAL,
    url TEXT,
    status TEXT NOT NULL DEFAULT 'wanted',
    notes TEXT,
    photo_path TEXT,
    created_at TEXT NOT NULL DEFAULT 'CURRENT_TIMESTAMP'
  );
`);

// Column migrations for existing databases — safe to run on every startup
const firearmColumns = (sqlite.prepare("SELECT name FROM pragma_table_info('firearms')").all() as { name: string }[]).map(r => r.name);
if (!firearmColumns.includes('generation'))              sqlite.exec("ALTER TABLE firearms ADD COLUMN generation TEXT");
if (!firearmColumns.includes('service_interval_rounds')) sqlite.exec("ALTER TABLE firearms ADD COLUMN service_interval_rounds INTEGER");
if (!firearmColumns.includes('current_value'))           sqlite.exec("ALTER TABLE firearms ADD COLUMN current_value REAL");
if (!firearmColumns.includes('tags'))                    sqlite.exec("ALTER TABLE firearms ADD COLUMN tags TEXT");
if (!firearmColumns.includes('clean_interval_days'))     sqlite.exec("ALTER TABLE firearms ADD COLUMN clean_interval_days INTEGER");
if (!firearmColumns.includes('status'))                  sqlite.exec("ALTER TABLE firearms ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
if (!firearmColumns.includes('transfer_date'))           sqlite.exec("ALTER TABLE firearms ADD COLUMN transfer_date TEXT");
if (!firearmColumns.includes('transfer_to'))             sqlite.exec("ALTER TABLE firearms ADD COLUMN transfer_to TEXT");
if (!firearmColumns.includes('transfer_price'))          sqlite.exec("ALTER TABLE firearms ADD COLUMN transfer_price REAL");
if (!firearmColumns.includes('transfer_notes'))          sqlite.exec("ALTER TABLE firearms ADD COLUMN transfer_notes TEXT");
if (!firearmColumns.includes('barrel_round_count'))      sqlite.exec("ALTER TABLE firearms ADD COLUMN barrel_round_count INTEGER NOT NULL DEFAULT 0");
if (!firearmColumns.includes('barrel_rated_rounds'))     sqlite.exec("ALTER TABLE firearms ADD COLUMN barrel_rated_rounds INTEGER");
if (!firearmColumns.includes('nsn'))                     sqlite.exec("ALTER TABLE firearms ADD COLUMN nsn TEXT");
if (!firearmColumns.includes('no_serial'))               sqlite.exec("ALTER TABLE firearms ADD COLUMN no_serial INTEGER NOT NULL DEFAULT 0");

const ammoColumns = (sqlite.prepare("SELECT name FROM pragma_table_info('ammo_inventory')").all() as { name: string }[]).map(r => r.name);
if (!ammoColumns.includes('low_stock_threshold'))        sqlite.exec("ALTER TABLE ammo_inventory ADD COLUMN low_stock_threshold INTEGER NOT NULL DEFAULT 0");
if (!ammoColumns.includes('lot_number'))                 sqlite.exec("ALTER TABLE ammo_inventory ADD COLUMN lot_number TEXT");

const sessionColumns = (sqlite.prepare("SELECT name FROM pragma_table_info('range_sessions')").all() as { name: string }[]).map(r => r.name);
if (!sessionColumns.includes('tags'))                    sqlite.exec("ALTER TABLE range_sessions ADD COLUMN tags TEXT");

const accColumns = (sqlite.prepare("SELECT name FROM pragma_table_info('accessories')").all() as { name: string }[]).map(r => r.name);
if (!accColumns.includes('lumens'))               sqlite.exec("ALTER TABLE accessories ADD COLUMN lumens INTEGER");
if (!accColumns.includes('power_type'))           sqlite.exec("ALTER TABLE accessories ADD COLUMN power_type TEXT");
if (!accColumns.includes('battery_type'))         sqlite.exec("ALTER TABLE accessories ADD COLUMN battery_type TEXT");
if (!accColumns.includes('photo_path'))           sqlite.exec("ALTER TABLE accessories ADD COLUMN photo_path TEXT");
if (!accColumns.includes('zero_data'))            sqlite.exec("ALTER TABLE accessories ADD COLUMN zero_data TEXT");
if (!accColumns.includes('battery_changed_date')) sqlite.exec("ALTER TABLE accessories ADD COLUMN battery_changed_date TEXT");

const drillColumns = (sqlite.prepare("SELECT name FROM pragma_table_info('drills')").all() as { name: string }[]).map(r => r.name);
if (!drillColumns.includes('par_time')) sqlite.exec("ALTER TABLE drills ADD COLUMN par_time REAL");

const footageColumns = (sqlite.prepare("SELECT name FROM pragma_table_info('footage')").all() as { name: string }[]).map(r => r.name);
if (!footageColumns.includes('uspsa_match_id')) sqlite.exec("ALTER TABLE footage ADD COLUMN uspsa_match_id INTEGER REFERENCES uspsa_matches(id) ON DELETE SET NULL");
if (!footageColumns.includes('uspsa_stage_id')) sqlite.exec("ALTER TABLE footage ADD COLUMN uspsa_stage_id INTEGER REFERENCES uspsa_stages(id) ON DELETE SET NULL");

const uspsaMatchColumns = (sqlite.prepare("SELECT name FROM pragma_table_info('uspsa_matches')").all() as { name: string }[]).map(r => r.name);
if (!uspsaMatchColumns.includes('firearm_id'))   sqlite.exec("ALTER TABLE uspsa_matches ADD COLUMN firearm_id INTEGER REFERENCES firearms(id) ON DELETE SET NULL");
if (!uspsaMatchColumns.includes('ammo_id'))      sqlite.exec("ALTER TABLE uspsa_matches ADD COLUMN ammo_id INTEGER REFERENCES ammo_inventory(id) ON DELETE SET NULL");
if (!uspsaMatchColumns.includes('rounds_fired')) sqlite.exec("ALTER TABLE uspsa_matches ADD COLUMN rounds_fired INTEGER");
if (!uspsaMatchColumns.includes('session_id'))   sqlite.exec("ALTER TABLE uspsa_matches ADD COLUMN session_id INTEGER REFERENCES range_sessions(id) ON DELETE SET NULL");

// Consistent copy of the live DB. A plain file copy would miss writes still in the WAL file.
export async function backupDatabase(destination: string): Promise<void> {
  await sqlite.backup(destination);
}

export const db = drizzle(sqlite, { schema });
export type DB = typeof db;
