import {chromium} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
await mkdir('artifacts',{recursive:true});
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const page=await browser.newPage();const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
for(const [name,width,height] of [['desktop',1440,1000],['mobile',390,844]] as const){await page.setViewportSize({width,height});await page.goto('http://localhost:3000');await page.getByText('CƠM TRƯA 365').first().waitFor();await page.screenshot({path:`artifacts/${name}.png`,fullPage:true});const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);if(overflow)throw Error(`${name}: horizontal overflow`);}
await browser.close();if(errors.length)throw Error(errors.join('\n'));console.log('Desktop/mobile: no horizontal overflow, no page errors; login screen only.');
