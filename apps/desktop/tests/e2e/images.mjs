import fs from 'node:fs'
import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import * as mupdf from 'mupdf'
import assert from 'node:assert/strict'
const js=await build({entryPoints:['src/photos.ts'],bundle:true,write:false,format:'iife',globalName:'test'})
const b=await chromium.launch({executablePath:process.env.CHROME})
try{
 const p=await b.newPage()
 await p.addScriptTag({content:js.outputFiles[0].text})
 const encoded=await p.evaluate(async source=>{
  const first={src:'data:image/png;base64,'+source,name:'第一张.png',rotation:0}
  const f=await test.photoBook([first,{...first,rotation:90}])
  const buf=new Uint8Array(await f.arrayBuffer())
  let s='';for(let k=0;k<buf.length;k+=16384)s+=String.fromCharCode(...buf.subarray(k,k+16384))
  return btoa(s)
 },fs.readFileSync(process.env.CHOIR_PHOTO || '../../.artifacts/test/recognition-legacy/photo.png').toString('base64'))
 const doc=mupdf.Document.openDocument(Buffer.from(encoded,'base64'),'application/pdf')
 assert.equal(doc.countPages(),2)
 const a=doc.loadPage(0).getBounds(),c=doc.loadPage(1).getBounds()
 assert.equal(a[2],c[3]);assert.equal(a[3],c[2])
 console.log('合并与旋转通过',a,c)
}finally{await b.close()}
