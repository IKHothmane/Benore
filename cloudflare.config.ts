import {bindings,defineConfig} from "cf/config";
import * as entrypoint from "./worker.js" with {type:"cf-worker"};
// Base « benore-db » du compte Cloudflare du client (bf5848521789ef43fb7c0bf23bf08c53) :
// déployer le Worker sur ce même compte.
export default defineConfig({
  worker:{
    name:"benore",
    entrypoint,
    compatibilityDate:"2026-12-22",
    assets:{runWorkerFirst:true},
    env:{ASSETS:bindings.assets(),DB:bindings.d1({id:"fe9f6995-7edd-48af-a3a0-05d5613e550f",name:"benore-db"})}
  }
});
