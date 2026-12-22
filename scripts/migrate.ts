import {readFile} from 'node:fs/promises';
import {db} from '../lib/db';
await db().unsafe(await readFile('db/001_init.sql','utf8')); await db().end(); console.log('Đã khởi tạo database.');
