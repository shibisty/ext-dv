// Build of the extension pages. @gdrjs/* are read from the gdr sources ("gdr-source" condition) unless GDR_FROM=dist.
import { resolve } from 'node:path';
import { defaultClientConditions, defineConfig, type Plugin } from 'vite';

/**
 * unrar (node-unrar-js) is Emscripten output: its embind helper builds functions with `new Function`, which the extension's
 * content security policy forbids. The same function without eval: an object literal gives it its name.
 */
const CRAFT_INVOKER = `function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){
  var argCount=argTypes.length;
  if(argCount<2){throwBindingError("argTypes array size mismatch! Must at least get return value and 'this' types!")}
  var isClassMethodFunc=argTypes[1]!==null&&classType!==null;
  var needsDestructorStack=false;
  for(var i=1;i<argTypes.length;++i){if(argTypes[i]!==null&&argTypes[i].destructorFunction===undefined){needsDestructorStack=true;break}}
  var returns=argTypes[0].name!=="void";
  var expected=argCount-2;
  return function(){
    if(arguments.length!==expected){throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+expected+" args!")}
    var destructors=needsDestructorStack?[]:null;
    var invokerArgs=[cppTargetFunc];
    var thisWired;
    if(isClassMethodFunc){thisWired=argTypes[1].toWireType(destructors,this);invokerArgs.push(thisWired)}
    var wired=new Array(expected);
    for(var i=0;i<expected;++i){wired[i]=argTypes[i+2].toWireType(destructors,arguments[i]);invokerArgs.push(wired[i])}
    var rv=cppInvokerFunc.apply(null,invokerArgs);
    if(needsDestructorStack){runDestructors(destructors)}
    else{for(var j=isClassMethodFunc?1:2;j<argTypes.length;++j){var p=j===1?thisWired:wired[j-2];if(argTypes[j].destructorFunction!==null){argTypes[j].destructorFunction(p)}}}
    if(returns){return argTypes[0].fromWireType(rv)}
  }
}`;

const unrarNoEval = (): Plugin => ({
  name: 'unrar-no-eval',
  transform(code, id) {
    if (!/node-unrar-js[\\/].*unrar\.js$/.test(id)) return null;
    const out = code.replace(/function createNamedFunction\(name,body\)\{[\s\S]*?\)\(body\)\}/,
      'function createNamedFunction(name,body){name=makeLegalFunctionName(name);return{[name]:function(){return body.apply(this,arguments)}}[name]}');
    // embind builds each call wrapper from source text with the Function constructor: the generic wrapper of
    // Emscripten's DYNAMIC_EXECUTION=0 mode does the same work without code generation
    const out2 = out.replace(/function craftInvokerFunction\(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc\)\{[\s\S]*?return invokerFunction\}/, CRAFT_INVOKER);
    if (out === code || out2 === out) this.error('unrar.js: embind helpers not found (new node-unrar-js version?)');
    return { code: out2, map: null };
  },
});

const conditions = process.env.GDR_FROM === 'dist' ? [] : ['gdr-source'];

export default defineConfig(({ mode }) => ({
  root: __dirname,
  base: './',
  publicDir: 'public',
  resolve: { conditions: [...conditions, ...defaultClientConditions], preserveSymlinks: true },
  plugins: [unrarNoEval()],
  worker: { format: 'es', plugins: () => [unrarNoEval()], rollupOptions: { output: { entryFileNames: 'assets/[name].js' } } },
  build: {
    outDir: process.env.DV_OUT_DIR ?? 'dist/.build',
    emptyOutDir: true,
    target: ['chrome116', 'firefox128'],
    sourcemap: mode === 'development',
    minify: mode !== 'development',
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        viewer: resolve(__dirname, 'viewer.html'),
        popup: resolve(__dirname, 'popup.html'),
        background: resolve(__dirname, 'src/background.ts'),
        hltv: resolve(__dirname, 'src/hltv.ts'),
      },
      output: {
        // stable names: the unpacked extension can be updated in place without leftovers
        entryFileNames: (c) => (c.name === 'background' || c.name === 'hltv' ? `${c.name}.js` : 'assets/[name].js'),
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
}));
