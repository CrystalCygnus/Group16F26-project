// Opt-in real Docker tests; SQL fixtures are rolled back, never committed/deleted.
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const crypto=require('node:crypto');const {spawnSync}=require('node:child_process');
const {admin,verify,identity}=require('../docker/migrate.cjs');
const tables=['users','vehicles','drivervehicles','parentinvitations','parentdriverlinks','trips','tripdata','drivingscores','consentrecords'];
const snapshot=()=>crypto.createHash('sha256').update(tables.map(t=>admin(`SELECT * FROM ${t} ORDER BY 1;`)).join('\n')).digest('hex');
(async()=>{
 await identity(); verify(); const before=snapshot();
 const grants=admin("SHOW GRANTS FOR 'vehicle_link_app'@'%';");
 assert(!/`(?:trips|tripdata|drivingscores|consentrecords)`/.test(grants),'Unexpected future feature grants');
 const sql=fs.readFileSync(path.join(__dirname,'phase2-erd.integration.sql'),'utf8');
 const expected=[...sql.matchAll(/-- EXPECT (\d+):/g)].map(m=>Number(m[1]));
 const result=spawnSync('docker',['exec','-i','driver-safety-db-mysql-1','bash','-c',
  'export MYSQL_PWD="$(cat /run/secrets/mysql_root_password)"; exec mysql -uroot --force --batch --skip-column-names driver_monitoring_dev'],
  {input:sql,encoding:'utf8'});
 // --force is confined to a rollback-only test with an exact expected-error list.
 assert.equal(snapshot(),before,'Data changed despite rollback');
 assert.equal(result.status,0,'Test client failed');
 const errors=[...result.stderr.matchAll(/ERROR (\d+)/g)].map(m=>Number(m[1]));
 assert.deepEqual(errors,expected,'Unexpected constraint result (no SQL/private data logged)');
 const lines=result.stdout.trim().split(/\r?\n/);
 assert.equal(lines.length,8,'Missing successful assertion');assert(lines.every(x=>x.startsWith('PASS ')));
 console.log(lines.join('\n'));console.log(`PASS ${errors.length} expected constraint failures; nine-table data snapshot unchanged; grants unchanged`);
 assert.equal(admin("SHOW GRANTS FOR 'vehicle_link_app'@'%';"),grants);
})().catch(e=>{console.error(e.message);process.exitCode=1;});
