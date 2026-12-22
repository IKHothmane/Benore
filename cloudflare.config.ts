import {bindings,defineConfig} from "cf/config";
import * as entrypoint from "./worker.js" with {type:"cf-worker"};
export default defineConfig({
  worker:{
    name:"benore",
    entrypoint,
    compatibilityDate:"2026-12-22",
    assets:{runWorkerFirst:true},
    env:{ASSETS:bindings.assets(),DB:bindings.d1({id:"c8f0f2ee-f8a6-4f17-8680-90ecb38cdfbe",name:"benore-db"})}
  }
});
