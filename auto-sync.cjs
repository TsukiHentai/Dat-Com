const {execFileSync} = require('node:child_process');
const cwd=__dirname;let updating=false;
const git=args=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
function check(){if(updating)return;try{const local=git(['rev-parse','HEAD']);const remote=git(['ls-remote','origin','refs/heads/main']).split(/\s+/)[0];if(!remote||remote===local)return;updating=true;console.log(`[Dat-Com] Deploying ${remote}`);execFileSync('bash',['./deploy.sh'],{cwd,stdio:'inherit'});}catch(error){console.error('[Dat-Com] Auto-sync failed:',error.message);}finally{updating=false;}}
check();setInterval(check,15000);
