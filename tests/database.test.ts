import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
test('Migration PostgreSQL: FK, isolation RLS, unique menu/order/pickup',async()=>{
 const db=new PGlite();try{
 await db.exec((await readFile('db/001_init.sql','utf8')).replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;',''));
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
 await db.exec("CREATE ROLE test_anon; GRANT SELECT ON ALL TABLES IN SCHEMA public TO test_anon; SET ROLE test_anon;");
 assert.equal((await db.query('SELECT * FROM groups')).rows.length,0);
 }finally{await db.close();}
});
