// Docker-only, additive V001 runner. Default is read-only preflight; --apply writes.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const container = 'driver-safety-db-mysql-1';
const migration = fs.readFileSync(path.join(__dirname, '../migrations/001-phase2-erd.sql'), 'utf8');
const baseline = ['users', 'vehicles', 'drivervehicles', 'parentinvitations', 'parentdriverlinks'];
const newTables = ['trips', 'tripdata', 'drivingscores', 'consentrecords'];
function admin(sql, force = false) {
  try {
    return execFileSync('docker', ['exec', '-i', container, 'bash', '-c',
      'export MYSQL_PWD="$(cat /run/secrets/mysql_root_password)"; exec mysql -uroot --batch --raw --skip-column-names ' + (force ? '--force ' : '') + 'driver_monitoring_dev'],
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 }).trim();
  } catch { throw new Error('Docker SQL failed; stopped. Inspect schema for partial migration; no destructive recovery attempted.'); }
}
const rows = sql => { const result = admin(sql); return result ? result.split('\n').map(JSON.parse) : []; };
const normalize = x => String(x ?? '').replace(/\\'/g, "'").replace(/[`\s]/g, '').toLowerCase();
function inventory() { return admin('SHOW TABLES;').split(/\s+/); }
function snapshot() {
  const text = baseline.map(table => admin(`SHOW CREATE TABLE ${table}; SELECT * FROM ${table} ORDER BY 1;`)).join('\n');
  return crypto.createHash('sha256').update(text).digest('hex');
}
async function identity() {
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307'; process.env.DB_NAME = 'driver_monitoring_dev';
  const { getPool } = require('../../backend/db');
  const pool = getPool();
  try {
    const [r] = await pool.query('SELECT @@server_uuid uuid, DATABASE() db, CURRENT_USER() account');
    assert.equal(r[0].uuid, admin('SELECT @@server_uuid;'));
    assert.equal(r[0].db, 'driver_monitoring_dev');
    assert.equal(r[0].account, 'vehicle_link_app@%');
    console.log('PASS Docker identity: host 127.0.0.1:3307 matches container UUID');
  } finally { await pool.end(); }
}
function verify() {
  const tables = inventory();
  for (const t of [...baseline, ...newTables]) assert(tables.includes(t), `Missing ${t}`);
  const engines=rows("SELECT JSON_OBJECT('name',TABLE_NAME,'engine',ENGINE,'collation',TABLE_COLLATION) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE();");
  for (const t of [...baseline,...newTables]) {
    const metadata=engines.find(r=>r.name===t);
    assert.equal(metadata.engine,'InnoDB');
    assert.equal(metadata.collation,'utf8mb4_0900_ai_ci');
  }
  const existingFks=rows("SELECT JSON_OBJECT('table',TABLE_NAME,'col',COLUMN_NAME,'target',REFERENCED_TABLE_NAME,'targetCol',REFERENCED_COLUMN_NAME) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('drivervehicles','parentdriverlinks','parentinvitations') AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME,COLUMN_NAME;");
  assert.deepEqual(existingFks,[
    {table:'drivervehicles',col:'driver_id',target:'users',targetCol:'user_id'},
    {table:'drivervehicles',col:'vehicle_id',target:'vehicles',targetCol:'vehicle_id'},
    {table:'parentdriverlinks',col:'driver_id',target:'users',targetCol:'user_id'},
    {table:'parentdriverlinks',col:'parent_id',target:'users',targetCol:'user_id'},
    {table:'parentinvitations',col:'driver_id',target:'users',targetCol:'user_id'},
  ],'Existing relationship drift');
  assert.equal(admin("SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME IN ('trips','tripdata','drivingscores','consentrecords') AND (DELETE_RULE <> 'RESTRICT' OR UPDATE_RULE <> 'RESTRICT');"),'0');
  for (const [, table, body] of migration.matchAll(/CREATE TABLE `(\w+)` \(([\s\S]*?)\) ENGINE=InnoDB;/g)) {
    const expected = [...body.matchAll(/^\s*`(\w+)` ([^\n]+),?$/gm)].map(([, name, definition]) => {
      const type = definition.match(/^(ENUM\([^)]*\)|[A-Z]+(?:\(\d+(?:,\d+)?\))?(?: UNSIGNED)?)/)[0];
      const def = definition.match(/DEFAULT (CURRENT_TIMESTAMP\(3\)|'[^']*'|NULL|\d+)/)?.[1];
      return { name, type: normalize(type), nullable: !definition.includes('NOT NULL'),
        def: def === undefined || def === 'NULL' ? null : def.replace(/^'|'$/g, '').toLowerCase(), auto: definition.includes('AUTO_INCREMENT') };
    });
    const actual = rows(`SELECT JSON_OBJECT('name',COLUMN_NAME,'type',COLUMN_TYPE,'nullable',IF(IS_NULLABLE='YES',TRUE,FALSE),'def',COLUMN_DEFAULT,'auto',IF(EXTRA LIKE '%auto_increment%',TRUE,FALSE)) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='${table}' ORDER BY ORDINAL_POSITION;`).map(r=>({...r,nullable:!!r.nullable,auto:!!r.auto,type:normalize(r.type),def:r.def===null?null:r.def.toLowerCase()}));
    assert.deepEqual(actual, expected, `${table} columns drift`);
    const indexes = [...body.matchAll(/(PRIMARY KEY|UNIQUE KEY `([^`]+)`|KEY `([^`]+)`) \(([^)]+)\)/g)].map(([,kind,u,k,cols])=>({name:u||k||'PRIMARY',unique:kind.startsWith('PRIMARY')||kind.startsWith('UNIQUE'),cols:cols.replace(/[`\s]/g,'')})).sort((a,b)=>a.name.localeCompare(b.name));
    const actualIndexes = rows(`SELECT JSON_OBJECT('name',INDEX_NAME,'unique',IF(MIN(NON_UNIQUE)=0,TRUE,FALSE),'cols',GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',')) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='${table}' GROUP BY INDEX_NAME;`).map(r=>({...r,unique:!!r.unique})).sort((a,b)=>a.name.localeCompare(b.name));
    assert.deepEqual(actualIndexes,indexes,`${table} indexes drift`);
    const fk = [...body.matchAll(/CONSTRAINT `(fk_\w+)` FOREIGN KEY \(`(\w+)`\) REFERENCES `(\w+)` \(`(\w+)`\)/g)].map(([,name,col,target,targetCol])=>({name,col,target,targetCol}));
    assert.deepEqual(rows(`SELECT JSON_OBJECT('name',CONSTRAINT_NAME,'col',COLUMN_NAME,'target',REFERENCED_TABLE_NAME,'targetCol',REFERENCED_COLUMN_NAME) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='${table}' AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY CONSTRAINT_NAME;`),fk);
    const checks = [...body.matchAll(/CONSTRAINT `(chk_\w+)` CHECK \(([^\n]+)\)/g)].map(([,name,clause])=>({name,clause:normalize(clause).replace(/[()]/g,'')})).sort((a,b)=>a.name.localeCompare(b.name));
    const actualChecks=rows(`SELECT JSON_OBJECT('name',c.CONSTRAINT_NAME,'clause',c.CHECK_CLAUSE) FROM information_schema.CHECK_CONSTRAINTS c JOIN information_schema.TABLE_CONSTRAINTS t ON t.CONSTRAINT_SCHEMA=c.CONSTRAINT_SCHEMA AND t.CONSTRAINT_NAME=c.CONSTRAINT_NAME WHERE t.TABLE_SCHEMA=DATABASE() AND t.TABLE_NAME='${table}';`).map(r=>({...r,clause:normalize(r.clause).replace(/_utf8mb4|_utf8mb3|_latin1/g,'').replace(/[()]/g,'')})).sort((a,b)=>a.name.localeCompare(b.name));
    assert.deepEqual(actualChecks,checks,`${table} CHECK drift`);
  }
  const triggers=[...migration.matchAll(/CREATE TRIGGER `(\w+)` BEFORE (INSERT|UPDATE|DELETE) ON `(\w+)` FOR EACH ROW\n([\s\S]*?)\$\$/g)].map(([,name,event,table,body])=>({name,event,table,body:normalize(body.replace(/--[^\n]*/g,''))})).sort((a,b)=>a.name.localeCompare(b.name));
  const actualTriggers=rows("SELECT JSON_OBJECT('name',TRIGGER_NAME,'event',EVENT_MANIPULATION,'table',EVENT_OBJECT_TABLE,'body',ACTION_STATEMENT) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND EVENT_OBJECT_TABLE IN ('trips','tripdata','drivingscores','consentrecords') AND ACTION_TIMING='BEFORE';").map(r=>({...r,body:normalize(r.body.replace(/--[^\n]*/g,''))})).sort((a,b)=>a.name.localeCompare(b.name));
  assert.deepEqual(actualTriggers,triggers,'NFR-4 triggers drift');
  console.log('PASS all nine tables present; V001 columns, indexes, FKs, CHECKs and triggers match');
}
async function main() {
  await identity();
  // This version may only create new objects, never mutate baseline objects/data.
  assert(!/\b(DROP|ALTER|TRUNCATE|RENAME|GRANT|REVOKE)\b|DELETE\s+FROM|INSERT\s+INTO/i.test(migration.replace(/--[^\n]*/g,'')));
  assert.deepEqual([...migration.matchAll(/CREATE TABLE `(\w+)`/g)].map(m=>m[1]),newTables);
  const tables=inventory(); baseline.forEach(t=>assert(tables.includes(t),`Missing baseline ${t}`));
  assert.equal(admin("SELECT DEFAULT_COLLATION_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=DATABASE();"),'utf8mb4_0900_ai_ci','Database collation drift');
  for (const [table,column] of [['users','user_id'],['drivervehicles','link_id']]) {
    assert.equal(admin(`SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='${table}' AND COLUMN_NAME='${column}';`),'int unsigned');
  }
  const count=newTables.filter(t=>tables.includes(t)).length;
  assert(count===0||count===4,'Partial V001 detected: stop and review, never reset tables');
  if(count===4){verify();console.log('V001 already matches; no SQL executed');return;}
  console.log('PLAN: CREATE four missing tables + five NFR-4 triggers; no ALTER/DROP/data changes/grants');
  if(!process.argv.includes('--apply'))return;
  const before=snapshot();
  const grants=admin("SHOW GRANTS FOR 'vehicle_link_app'@'%';");
  try {
    admin(migration);
    verify();
  } finally {
    assert.equal(snapshot(),before,'Existing five tables/data changed');
    assert.equal(admin("SHOW GRANTS FOR 'vehicle_link_app'@'%';"),grants,'Privileges changed');
  }
  console.log('PASS V001 applied; original five tables/data and application grants unchanged');
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={admin,rows,inventory,snapshot,verify,identity};
