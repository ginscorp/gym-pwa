import { EXERCISE_IMAGES } from "../public/config/exercise-media.js";
import { EXERCISE_LIBRARY } from "../public/config/exercise-library.js";
import { EXERCISE_CONFIG, catalogExerciseId } from "../public/config/training-config.js";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const {version}=JSON.parse(await readFile(path.join(root,"package.json"),"utf8"));
const source=path.join(root,"public");
const dist=path.join(root,"dist");
const shellRoot = dist;
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");

async function scan(dir,prefix="",out=new Map()) {
  for (const item of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
    if (item.name.startsWith(".")) continue;
    const name=prefix+item.name;
    if (item.isDirectory()) await scan(path.join(dir,item.name),name+"/",out);
    else if (item.isFile()) out.set(name,await readFile(path.join(dir,item.name)));
    else throw new Error(`Unsupported source file: ${name}`);
  }
  return out;
}
const files=await scan(source);
const exerciseMedia=new Set();
for (const [id, filename] of EXERCISE_IMAGES) {
  const file = `exercise-media/${filename}`;
  if (catalogExerciseId(id) !== id || !(Object.hasOwn(EXERCISE_CONFIG, id) || EXERCISE_LIBRARY.has(id))) {
    throw new Error(`Invalid exercise image ID: ${id}`);
  }
  if (!/^[a-zA-Z0-9_-]+\.(?:webp|jpe?g|png|svg)$/.test(filename) || !files.get(file)?.length) {
    throw new Error(`Invalid or missing exercise image: ${filename}`);
  }
  exerciseMedia.add(file);
}
for (const file of files.keys()) {
  if (file.startsWith("exercise-media/") && !exerciseMedia.has(file)) files.delete(file);
}
const publicIcons=new Set([...files.keys()].filter(name=>name.startsWith("icons/")));
const required=["app.js","db.js","index.html","manifest.webmanifest","sw.js","vendor/chart.umd.js"];
for(const name of required) if(!files.has(name)) throw new Error(`Missing ${name}`);
const typeOf=name=>({".js":"javascript",".css":"text/css",".png":"image/png",".svg":"image/svg+xml",".webp":"image/webp",".jpg":"image/jpeg",".jpeg":"image/jpeg",
 ".html":"text/html",".webmanifest":"manifest"}[path.extname(name)]);
const sectionArt = [...files.keys()].filter(name => /^art\/(?:amber-[a-z-]+|titan-dumbbell)\.webp$/.test(name));
const optional = new Set(["vendor/chart.umd.js", ...sectionArt, ...exerciseMedia]);
const privateCore=name=>Boolean(typeOf(name)) && !optional.has(name) && !name.startsWith("auth/") && name!=="login.html";
const builderHash=hash(await readFile(fileURLToPath(import.meta.url)));
const release=hash(JSON.stringify([builderHash,version,...[...files].map(([name,data])=>[name,hash(data)])])).slice(0,20);
const base="/assets/"+release+"/";
const sw=files.get("sw.js").toString();
files.delete("sw.js");
for (const [name,bytes] of files) {
  if (name.startsWith("vendor/")) continue;
  let text=bytes.toString();
  if(name.endsWith(".js")) {
    text=text.replace(/((?:from\s*|import\(\s*|new URL\(\s*)["'])(\.{1,2}\/[^"'?\s]+)(?:\?v=[^"'\s]+)?(?=["'])/g,
      (_,prefix,relative)=>{
        const target=path.posix.normalize(path.posix.join(path.posix.dirname(name),relative));
        if(!files.has(target)) throw new Error(`Unresolved reference: ${name} → ${relative}`);
        return prefix+relative;
      });
    for(const match of text.matchAll(/["'](\.\.?\/vendor\/[^"']+)["']/g)) {
      const target=path.posix.normalize(path.posix.join(path.posix.dirname(name),match[1]));
      if(!files.has(target)) throw new Error(`Unresolved optional asset: ${target}`);
    }
  }
  if(name.endsWith(".html") || name.endsWith(".webmanifest") || name.endsWith(".css")) {
    text=text.replace(/(["'])\/(?!\/)([a-z0-9/_-]+\.[a-z0-9]+)(?:\?v=[^"'\s]+)?(?=["'])/gi,
      (match,quote,target)=>{
        if (target==="manifest.webmanifest") return quote+"/manifest.webmanifest";
        // The browser uses stable icon paths for installing this PWA.
        if ((name==="manifest.webmanifest" || name.endsWith(".html")) && publicIcons.has(target)) {
          return quote+"/"+target+"?v="+release;
        }
        return files.has(target) ? quote+base+target : match;
      });
  }
  if(/\.(?:js|html|webmanifest|css)$/.test(name)) files.set(name,Buffer.from(text));
}
const manifest={release,version,base,core:[],optional:[]};
for(const [name,bytes] of files) {
  const dest=path.join(dist,base.slice(1),name);
  await mkdir(path.dirname(dest),{recursive:true});
  await writeFile(dest,bytes);
  const descriptor={url:base+name,sha256:hash(bytes),type:typeOf(name)};
  if (privateCore(name)) manifest.core.push(descriptor);
  if (optional.has(name)) manifest.optional.push(descriptor);
}
// Revalidate these entry points. Older content-addressed versions stay available for active clients.
for(const name of ["index.html","manifest.webmanifest","robots.txt",...publicIcons]) {
  const dest=path.join(shellRoot,name);
  await mkdir(path.dirname(dest),{recursive:true});
  await writeFile(dest,files.get(name));
}
await writeFile(path.join(shellRoot,"release-manifest.json"),JSON.stringify(manifest,null,2)+"\n");
await writeFile(path.join(shellRoot,"sw.js"),"const RELEASE = "+JSON.stringify(manifest)+";\n"+sw);
console.log(`Gym ${version} build ${release}: ${manifest.core.length} core and ${manifest.optional.length} optional resources → ${shellRoot}`);
