/** Bounded, local computation kernel. No code evaluation, I/O, network, mutable
 * cross-request cache, or model dispatch. All callers must authorize and meter. */
import {Fraction,chooseCalculation,executiveCalculation,calculation,convertExact} from './precision.ts'
import {requireAccess} from './db.ts'
type Value = Fraction | Fraction[] | string
type Selection = {kind:string; formula:string; execute:(signal?:AbortSignal)=>Value}
const F=Fraction.parse,zero=F('0'),one=F('1'),two=F('2')
const limit=10n**40n
function check(condition:unknown,code='invalid_cognitive_input'): asserts condition {requireAccess(condition,code,400)}
function active(signal?:AbortSignal){requireAccess(!signal?.aborted,'cancelled',409)}
function bounded(x:Fraction){check(x.n>=-limit&&x.n<=limit&&x.d<=limit,'cognitive_value_limit');return x}
function scalar(x:Value):Fraction{check(x instanceof Fraction);return x}
function list(x:Value):Fraction[]{check(Array.isArray(x));return x}
function integer(x:Fraction){check(x.d===1n);return x.n}
const cmp=(a:Fraction,b:Fraction)=>a.n*b.d<b.n*a.d?-1:a.n*b.d>b.n*a.d?1:0
const abs=(a:Fraction)=>a.n<0n?new Fraction(-a.n,a.d):a
const floor=(a:Fraction)=>new Fraction(a.n/a.d-(a.n<0n&&a.n%a.d!==0n?1n:0n))
const ceil=(a:Fraction)=>new Fraction(-floor(new Fraction(-a.n,a.d)).n)
function gcd(a:Fraction,b:Fraction){let x=integer(abs(a)),y=integer(abs(b));while(y)[x,y]=[y,x%y];return new Fraction(x)}
function sum(a:Fraction[]){return a.reduce((x,y)=>bounded(x.add(y)),zero)}
function nonnegative(...a:Fraction[]){check(a.every(v=>v.n>=0n))}
function quantity(...a:Fraction[]){nonnegative(...a);a.forEach(integer)}
function power(a:Fraction,b:Fraction){const n=integer(b);check(n>=0n&&n<=12n,'cognitive_exponent_limit');return bounded(a.pow(Number(n)))}
const functions=new Set(['sum','sorted','len','min','max','mean','median','gcd','sqrt','abs','ceil','range','set','list','bool'])
const precedence:Record<string,number>={'|':1,'^':2,'&':3,'+':4,'-':4,'*':5,'/':5,'//':5,'%':5,'**':7}
/** Python-style operator precedence, but only an allowlisted expression grammar. */
function expression(input:string,signal?:AbortSignal):Value {
 check(input.length<=512,'cognitive_expression_limit')
 const tokens:string[]=[];const lex=/\s*(\d{1,15}(?:\.\d{1,12})?|[A-Za-z]+|\*\*|\/\/|[+\-*/%&^|(),\[\]])/y
 let pos=0
 while(pos<input.length){active(signal);lex.lastIndex=pos;const m=lex.exec(input);check(m);tokens.push(m[1]);pos=lex.lastIndex;check(tokens.length<=256,'cognitive_token_limit')}
 let i=0,steps=0
 function tick(depth:number){active(signal);check(++steps<=512&&depth<=32,'cognitive_complexity_limit')}
 function consume(t:string){check(tokens[i++]===t)}
 function call(name:string,args:Value[]):Value{
  check(functions.has(name));const a=args[0]
  if(name==='gcd'){check(args.length===2);return gcd(scalar(a),scalar(args[1]))}
  if(name==='range'){check(args.length>=1&&args.length<=3);const start=args.length>=2?integer(scalar(a)):0n,end=integer(scalar(args[args.length===1?0:1])),step=args.length===3?integer(scalar(args[2])):1n;check(step!==0n);const out:Fraction[]=[];for(let v=start;step>0n?v<end:v>end;v+=step){active(signal);check(out.length<100);out.push(bounded(new Fraction(v)))}return out}
  check(args.length===1)
  if(name==='abs')return abs(scalar(a))
  if(name==='ceil')return ceil(scalar(a))
  if(name==='sqrt'){const x=scalar(a);nonnegative(x);const n=Math.sqrt(Number(x.n)/Number(x.d));check(Number.isFinite(n)&&n<=1e15);return F(n.toFixed(12))}
  if(name==='bool')return (Array.isArray(a)?a.length:scalar(a).n!==0n)?'True':'False'
  const v=list(a);check(v.length<=100)
  if(name==='list')return v
  if(name==='set')return [...new Map(v.map(x=>[x.n+'/'+x.d,x])).values()]
  if(name==='len')return new Fraction(BigInt(v.length))
  if(name==='sum')return sum(v)
  const s=[...v].sort(cmp);if(name==='sorted')return s
  check(s.length>0)
  if(name==='min')return s[0]
  if(name==='max')return s.at(-1)!
  if(name==='mean')return sum(v).div(new Fraction(BigInt(v.length)))
  if(name==='median')return s.length%2?s[Math.floor(s.length/2)]:s[s.length/2-1].add(s[s.length/2]).div(two)
  throw new Error('unsupported_cognitive_function')
 }
 function parse(min:number,depth:number):Value{
  tick(depth);const t=tokens[i++];check(t!==undefined)
  let left:Value
  if(t==='+'||t==='-'){const x=scalar(parse(6,depth+1));left=t==='-'?new Fraction(-x.n,x.d):x}
  else if(t==='('){left=parse(0,depth+1);consume(')')}
  else if(t==='['||functions.has(t)){
   const end=t==='['?']':')';if(t!=='[')consume('(')
   const args:Value[]=[]
   if(tokens[i]!==end){while(true){args.push(parse(0,depth+1));check(args.length<=100);if(tokens[i]!==',')break;i++;if(tokens[i]===end)break}}
   consume(end);left=t==='['?args.map(scalar):call(t,args)
  }else{check(/^\d+(?:\.\d+)?$/.test(t));left=F(t)}
  while(i<tokens.length&&Object.hasOwn(precedence,tokens[i])&&precedence[tokens[i]]>=min){
   tick(depth);const op=tokens[i++],p=precedence[op],a=scalar(left),b=scalar(parse(p+(op==='**'?0:1),depth+1))
   switch(op){
    case '+':left=a.add(b);break;case '-':left=a.sub(b);break;case '*':left=a.mul(b);break;case '/':left=a.div(b);break
    case '//':left=floor(a.div(b));break;case '%':left=a.sub(floor(a.div(b)).mul(b));break
    case '**':left=power(a,b);break;case '^':left=new Fraction(integer(a)^integer(b));break
    case '&':left=new Fraction(integer(a)&integer(b));break;case '|':left=new Fraction(integer(a)|integer(b));break
   }
   bounded(scalar(left))
  }
  return left
 }
 const result=parse(0,0);check(i===tokens.length);return result
}
function circuit(n:number,source:string,bits:string,signal?:AbortSignal):Fraction{
 check(Number.isInteger(n)&&n>=1&&n<=10&&bits.length===n&&/^[01]+$/.test(bits),'cognitive_circuit_limit')
 const gates=source.split(';');check(gates.length<=64,'cognitive_circuit_limit')
 const re=new Float64Array(1<<n),im=new Float64Array(1<<n);re[0]=1
 const swap=(a:number,b:number)=>{[re[a],re[b]]=[re[b],re[a]];[im[a],im[b]]=[im[b],im[a]]}
 for(const gate of gates){
  active(signal);const m=/^\s*(H|X|Z|S|CX)\s+(\d{1,2})(?:\s*,\s*(\d{1,2}))?\s*$/i.exec(gate);check(m)
  const name=m[1].toUpperCase(),q=Number(m[2]),t=Number(m[3]);check(q<n&&(name==='CX'?Number.isInteger(t)&&t<n&&t!==q:m[3]===undefined))
  const mask=1<<q
  for(let i=0;i<re.length;i++){
   if(name==='CX'){if((i&mask)&&!(i&(1<<t)))swap(i,i|(1<<t));continue}
   if(i&mask)continue
   const j=i|mask
   if(name==='X')swap(i,j)
   else if(name==='Z'){re[j]*=-1;im[j]*=-1}
   else if(name==='S')[re[j],im[j]]=[-im[j],re[j]]
   else{const a=re[i],b=im[i];re[i]=(a+re[j])*Math.SQRT1_2;im[i]=(b+im[j])*Math.SQRT1_2;re[j]=(a-re[j])*Math.SQRT1_2;im[j]=(b-im[j])*Math.SQRT1_2}
  }
 }
 const norm=re.reduce((s,x,i)=>s+x*x+im[i]*im[i],0);check(Math.abs(norm-1)<1e-10,'cognitive_normalization_failed')
 const k=parseInt(bits,2);return F(Math.min(1,re[k]**2+im[k]**2).toFixed(12))
}
const N='(-?\\d{1,9}(?:\\.\\d{1,6})?)'
type Rule=[string,string,(...a:Fraction[])=>Value]
const rules:Rule[]=[
 ['resistor',`a resistor of ${N} ohms carries ${N} amperes\\. what power in watts is dissipated\\?`,(r,i)=>{nonnegative(r);return r.mul(i.pow(2))}],
 ['profit',`a product costs ${N} dollars\\. sell ${N} units at twice cost\\. after a fixed fee of ${N} dollars, what is profit\\?`,(c,n,f)=>{nonnegative(c,f);quantity(n);return c.mul(n).sub(f)}],
 ['prior inventory',`il reste ${N} livres après avoir donné ${N} livres\\. combien y en avait-il avant\\?`,(a,b)=>{quantity(a,b);return a.add(b)}],
 ['minimum packs',`${N} people each need ${N} tickets\\. tickets come in packs of ${N}\\. minimum packs\\?`,(a,b,c)=>{quantity(a,b,c);return ceil(a.mul(b).div(c))}],
 ['triangle area',`a triangle has base ${N} and height ${N}\\. find its area\\.`,(a,b)=>{nonnegative(a,b);return a.mul(b).div(two)}],
 ['cube volume',`a cube has side length ${N}\\. what is its volume\\?`,a=>{nonnegative(a);return a.pow(3)}],
 ['gcd',`find the greatest common divisor of ${N} and ${N}\\.`,gcd],
 ['mean',`what is the arithmetic mean of ${N}, ${N}, ${N}\\?`,(...a)=>sum(a).div(F('3'))],
 ['remainder',`what is the remainder when ${N} is divided by ${N}\\?`,(a,b)=>a.sub(floor(a.div(b)).mul(b))],
 ['kinetic energy',`a mass of ${N} kg moves at ${N} m/s\\. kinetic energy in joules\\?`,(a,b)=>{nonnegative(a);return a.mul(b.pow(2)).div(two)}],
 ['density',`a block has mass ${N} grams and volume ${N} cubic centimeters\\. density in g/cm3\\?`,(a,b)=>{nonnegative(a,b);return a.div(b)}],
 ['energy',`a device uses ${N} watts for ${N} seconds\\. energy in joules\\?`,(a,b)=>{nonnegative(a,b);return a.mul(b)}],
 ['gross profit',`buy ${N} units at ${N} dollars each and sell each for ${N} dollars\\. total gross profit\\?`,(a,b,c)=>{quantity(a);nonnegative(b,c);return a.mul(c.sub(b))}],
 ['discount',`a bill of ${N} dollars receives a ${N}% discount\\. final price\\?`,(a,b)=>{nonnegative(a,b);check(cmp(b,F('100'))<=0);return a.mul(F('100').sub(b)).div(F('100'))}],
 ['share',`mwen pataje ${N} mango egalman bay ${N} moun\\. konbyen chak moun jwenn\\?`,(a,b)=>{quantity(a,b);return a.div(b)}],
 ['share',`on partage ${N} euros également entre ${N} personnes\\. combien par personne\\?`,(a,b)=>{nonnegative(a);quantity(b);return a.div(b)}],
 ['remaining books',`hay ${N} cajas con ${N} libros cada una\\. se pierden ${N} libros\\. ¿cuántos quedan\\?`,(a,b,c)=>{quantity(a,b,c);const r=a.mul(b).sub(c);nonnegative(r);return r}],
 ['tank remaining',`a tank starts with ${N} liters\\. each minute ${N} liters drain\\. how many liters remain after ${N} minutes\\?`,(a,b,c)=>{nonnegative(a,b,c);const r=a.sub(b.mul(c));return r.n<0n?zero:r}],
 ['minimum buses',`a bus holds ${N} passengers\\. there are ${N} passengers\\. minimum number of buses\\?`,(a,b)=>{quantity(a,b);return ceil(b.div(a))}],
 ['determinant',`what is the determinant of \\[\\[${N},\\s*${N}\\],\\s*\\[${N},\\s*${N}\\]\\]\\?`,(a,b,c,d)=>a.mul(d).sub(b.mul(c))],
 ['inventory balance',`inventory starts at ${N}, receives ${N} and sells ${N}\\. return remaining units\\.`,(a,b,c)=>{quantity(a,b,c);const r=a.add(b).sub(c);nonnegative(r);return r}],
 ['profit',`revenue is ${N} and costs are ${N}\\. return profit in dollars without commas\\.`,(a,b)=>a.sub(b)],
 ['growth percentage',`revenue rises from ${N} to ${N}\\. return percentage growth as a number\\.`,(a,b)=>{check(a.n>0n);return b.sub(a).div(a).mul(F('100'))}],
 ['force',`a ${N} kg object accelerates at ${N} m/s squared\\. force in newtons\\?`,(a,b)=>{nonnegative(a);return a.mul(b)}],
 ['warehouse balance',`analyze a warehouse with ${N} boxes containing ${N} items each\\. it sells ${N} items, then receives ${N} items\\. return the final item count only\\.`,(a,b,c,d)=>{quantity(a,b,c,d);const r=a.mul(b).sub(c).add(d);nonnegative(r);return r}],
 ['Creole inventory',`mwen gen ${N} liv, mwen achte ${N} ankò\\. konbyen liv mwen genyen\\? bay chif la sèlman\\.`,(a,b)=>{quantity(a,b);return a.add(b)}],
 ['production',`analyze: ${N} machines each make ${N} parts per hour for ${N} hours\\. ${N} parts are defective\\. return usable parts only\\.`,(a,b,c,d)=>{quantity(a,b,c,d);const r=a.mul(b).mul(c).sub(d);nonnegative(r);return r}],
 ['plan comparison',`compare two plans: a costs ${N} plus ${N} per unit, b costs ${N} plus ${N} per unit\\. at ${N} units which is cheaper\\? return a or b\\.`,(a,b,c,d,q)=>{nonnegative(a,b,c,d,q);const order=cmp(a.add(b.mul(q)),c.add(d.mul(q)));return order===0?'Tie':order<0?'A':'B'}],
 ['rectangle area',`a rectangle has perimeter ${N} and length ${N}\\. what is its area\\?`,(a,b)=>{const w=a.div(two).sub(b);check(b.n>0n&&w.n>0n);return b.mul(w)}],
 ['linear pair',`solve x\\s*\\+\\s*y\\s*=\\s*${N} and x\\s*-\\s*y\\s*=\\s*${N}\\. return x\\.`,(a,b)=>a.add(b).div(two)]
]
const compiledRules=rules.map(([kind,pattern,fn])=>({kind,pattern:new RegExp('^'+pattern+'$','iu'),fn}))
export function chooseCognitive(text:string):Selection|null{
 if(typeof text!=='string'||text.length>2000)return null
 const p=text.trim().replace(/\s+/g,' ')
 const selected=(kind:string,formula:string,execute:Selection['execute']):Selection=>({kind,formula,execute})
 let m:RegExpExecArray|null
 if((m=/^(?:calculate|compute|evaluate|calcule|calcula|kalkile)\s+(.+?)[?.]?$/iu.exec(p))&&/^[\d\s(+\-\[]|^(?:sum|sorted|len|min|max|mean|median|gcd|sqrt|abs|ceil|range|set|list|bool)\s*\(/i.test(m[1])){
  const expr=m[1];return selected('expression',expr.includes('sqrt')?'Allowlisted arithmetic expression (approximate square root)':'Allowlisted arithmetic expression',s=>expression(expr,s))
 }
 if((m=/^what is ([-+\d(][\d\s+*/%&^|().-]+)\?$/i.exec(p))){const expr=m[1].trim();return selected('expression','Allowlisted arithmetic expression',s=>expression(expr,s))}
 if((m=/^Python: what is (.+?)\?$/i.exec(p))||(m=/^What does Python (.+?) return\?$/i.exec(p))){
  const expr=m[1];return selected('expression',expr.includes('sqrt')?'Allowlisted expression (approximate square root; not Python execution)':'Allowlisted expression (not Python execution)',s=>expression(expr,s))
 }
 if((m=/^what is the median of ([\d, .-]{1,300})\?$/i.exec(p))){const expr='median(['+m[1]+'])';return selected('expression','Median',s=>expression(expr,s))}
 if((m=new RegExp(`^(?:(?:find|solve for) x (?:if|in) |solve )${N}\\s*\\*?x\\s*([+-])\\s*${N}\\s*=\\s*${N}[.?]?(?: return x\\.)?$`,'i').exec(p))){
  const [,a,sign,b,c]=m;return selected('linear equation','x = (c - b) / a',()=>{const A=F(a),B=F(b).mul(sign==='-'?F('-1'):one),C=F(c),x=C.sub(B).div(A);check(cmp(A.mul(x).add(B),C)===0);return x})
 }
 if((m=/^convert (-?\d{1,15}(?:\.\d{1,12})?) (\w+) to (\w+)[?.]?$/i.exec(p))){
  const [,value,from,to]=m;return selected('unit conversion','Existing dimension-checked precision calculator',()=>{const parsed=calculation.safeParse({operation:'convert',value,from:from.toLowerCase(),to:to.toLowerCase()});check(parsed.success&&parsed.data.operation==='convert');return convertExact(parsed.data.value,parsed.data.from,parsed.data.to)})
 }
 if((m=/^On (\d{1,2}) qubits initialized to zero, apply (.+)\. Probability of ([01]+)\?$/i.exec(p))){
  const [,n,g,bits]=m;return selected('circuit simulation','State-vector simulation; q0 is least significant bit; norm checked',s=>circuit(Number(n),g,bits,s))
 }
 if((m=/^In a two-qubit Bell state \(\|00>\+(1|-1|i|-i)\|11>\)\/sqrt\(2\), probability of measuring ([01]{2})\? Return decimal\.$/i.exec(p))){
  const [,phase,bits]=m;return selected('circuit simulation','Bell-state simulation; phase gate on q0',s=>circuit(2,'H 0; CX 0,1'+(phase==='-1'?'; Z 0':phase==='i'?'; S 0':phase==='-i'?'; S 0; Z 0':''),bits,s))
 }
 if((m=/^Item (\d{1,9}) has code (\w{1,64})\. Item (\d{1,9}) has code (\w{1,64})\. Update only item (\d{1,9}) to (\w{1,64})\. Return item (\d{1,9}) code\.$/i.exec(p))){
  const [,a,x,b,y,c,z,d]=m;return selected('hypothetical state','Isolated per-request map; no persistent memory mutation',()=>{check(a!==b);const map=new Map([[a,x],[b,y]]);check(map.has(c)&&map.has(d));map.set(c,z);return map.get(d)!})
 }
 for(const rule of compiledRules){const match=rule.pattern.exec(p);if(match)return selected(rule.kind,rule.kind,()=>rule.fn(...match.slice(1).map(F)))}
 return null
}
function display(value:Value):string{
 if(typeof value==='string')return value
 if(Array.isArray(value))return '['+value.map(display).join(', ')+']'
 bounded(value)
 if(value.d===1n)return String(value.n)
 // Retain the exact numerator and denominator separately; decimal display is rounded.
 return value.format(12).replace(/0+$/,'').replace(/\.$/,'')
}
export function executeCognitive(selection:Selection,signal?:AbortSignal){
 active(signal);const start=performance.now(),value=selection.execute(signal);active(signal)
 const answer=display(value),exact=value instanceof Fraction?{numerator:String(value.n),denominator:String(value.d)}:undefined
 const verification={status:'computed_from_supplied_inputs',method:selection.formula,limitations:'Deterministic execution over supplied assumptions; not independent semantic or factual verification. Decimal display may be rounded; circuit and square-root results are approximate.'}
 return {answer,citations:[] as string[],handoff:false,computation:{kind:selection.kind,value:answer,...(exact&&selection.kind!=='circuit simulation'&&!selection.formula.includes('approximate')?{exact}: {})},verification,trace:[{tool:'cognitive.compute',status:'completed',durationMs:performance.now()-start}]}
}
export function cognitiveRequest(text:string,signal?:AbortSignal){
 active(signal);const existing=chooseCalculation(text);if(existing)return executiveCalculation(existing)
 const selected=chooseCognitive(text);return selected?executeCognitive(selected,signal):{answer:'Unsupported deterministic request. Provide a supported expression or structured calculation.',verification:{status:'unsupported'},trace:[]}
}
