import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
test('Migration PostgreSQL: FK, isolation RLS, unique menu/order/pickup',async()=>{
 const db=new PGlite();try{
 await db.exec((await readFile('db/001_init.sql','utf8')).replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;',''));
 await db.exec(await readFile('db/002_schedule_audit.sql','utf8'));
 const group=(await db.query<{id:string}>("INSERT INTO groups(name,access_hash,admin_hash) VALUES('Test','hash','hash') RETURNING id")).rows[0].id;
 const member=(await db.query<{id:string}>('INSERT INTO members(group_id,name) VALUES($1,$2) RETURNING id',[group,'Đức'])).rows[0].id;
 const menu=(await db.query<{id:string}>("INSERT INTO menus(group_id,date,cutoff,price) VALUES($1,'2026-12-17','2026-12-17T10:30:00+07:00',35000) RETURNING id",[group])).rows[0].id;
 await assert.rejects(db.query("INSERT INTO menus(group_id,date,cutoff,price) VALUES($1,'2026-12-17',now(),35000)",[group]));
 const session=(await db.query<{id:string}>('INSERT INTO sessions(group_id) VALUES($1) RETURNING id',[group])).rows[0].id;
 await db.query("INSERT INTO orders(menu_id,member_id,session_id,portions) VALUES($1,$2,$3,'[]')",[menu,member,session]);
 await assert.rejects(db.query("INSERT INTO orders(menu_id,member_id,session_id,portions) VALUES($1,$2,$3,'[]')",[menu,member,session]));
 const spin=(await db.query<{id:string}>("INSERT INTO spin_history(menu_id,member_id,candidates) VALUES($1,$2,'[]') RETURNING id",[menu,member])).rows[0].id;
 await db.query('INSERT INTO pickup_history(menu_id,spin_id,member_id,confirmed_by) VALUES($1,$2,$3,$4)',[menu,spin,member,session]);
 await assert.rejects(db.query('INSERT INTO pickup_history(menu_id,spin_id,member_id,confirmed_by) VALUES($1,$2,$3,$4)',[menu,spin,member,session]));
 const second=(await db.query<{id:string}>('INSERT INTO members(group_id,name) VALUES($1,$2) RETURNING id',[group,'Hiển'])).rows[0].id;
 await db.query('INSERT INTO pickup_assignments(group_id,pickup_date,member_id,created_by,updated_by) VALUES($1,$2,$3,$4,$4),($1,$2,$5,$4,$4)',[group,'2026-12-23',member,session,second]);
 assert.equal((await db.query('SELECT id FROM pickup_assignments WHERE group_id=$1 AND pickup_date=$2',[group,'2026-12-23'])).rows.length,2);
 const assignment=(await db.query<{id:string;version:number}>('SELECT id,version FROM pickup_assignments WHERE member_id=$1',[member])).rows[0];
 const paid=await db.query('UPDATE pickup_assignments SET paid=true,version=version+1 WHERE id=$1 AND version=$2 RETURNING id',[assignment.id,assignment.version]);
 assert.equal(paid.rows.length,1);
 const stale=await db.query('UPDATE pickup_assignments SET paid=false,version=version+1 WHERE id=$1 AND version=$2 RETURNING id',[assignment.id,assignment.version]);
 assert.equal(stale.rows.length,0,'stale phone update must report conflict, not overwrite');
 const log=(await db.query<{id:string}>('INSERT INTO activity_logs(group_id,session_id,action,changes) VALUES($1,$2,$3,$4) RETURNING id',[group,session,'test-action',JSON.stringify({setting:'changed'})])).rows[0].id;
 await assert.rejects(db.query('UPDATE activity_logs SET action=$1 WHERE id=$2',['edited',log]));
 await assert.rejects(db.query('DELETE FROM activity_logs WHERE id=$1',[log]));
 const group2=(await db.query<{id:string}>('INSERT INTO groups(name,access_hash,admin_hash) VALUES($1,$2,$3) RETURNING id',['Test 2','hash','hash'])).rows[0].id;
 assert.equal((await db.query('SELECT id FROM pickup_assignments WHERE group_id=$1',[group2])).rows.length,0,'schedule stays isolated by group');
 assert.equal((await db.query('SELECT id FROM pickup_history WHERE menu_id=$1',[menu])).rows.length,1,'legacy pickup history remains intact');
 await db.exec("CREATE ROLE test_anon; GRANT SELECT ON ALL TABLES IN SCHEMA public TO test_anon; SET ROLE test_anon;");
 assert.equal((await db.query('SELECT * FROM groups')).rows.length,0);
 }finally{await db.close();}
});
