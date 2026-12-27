import {copyFileSync,existsSync,mkdirSync} from 'node:fs';
mkdirSync('/output',{recursive:true});
if(existsSync('PREDICTED.json')) copyFileSync('PREDICTED.json','/output/PREDICTED.json');
else console.log('PREDICTED.json bind pending: create fresh predicted.gg agent, resting bind order, signed receipt');
