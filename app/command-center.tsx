import {MemoryLifecycle} from './memory-lifecycle'
import {CreativeStudio} from './creative-studio'
import {SynapseCenter} from './synapse-center'
import {IndustryCenter} from './industry-center'
import {CompanySwitcher} from './company-switcher'
import {GeminiLive} from './gemini-live'
import {LiveOperations,type LiveSnapshot,type LiveWorkspace} from './live-operations'
import {ExperienceNavigation,NexusMark,WorkspaceShortcut,moduleIcon} from './omega-experience'
import {RefreshCw,Settings,Menu,Mic,LayoutGrid,Network,Workflow,LogOut} from 'lucide-react'
import type {VoiceInference} from '../backend/voice-inference'
import {semantics,SemanticEndpoint,SpeculativePreparation,type SemanticState} from '../lib/voice-semantics'
import {VoiceCaptureRecovery,captureAllowed,resemblesPlayback,InterruptionGate,joinVoiceDraft,selectVoiceRecognition,type VoiceRecognitionMode} from './voice-lifecycle'
import {OmegaCenter} from './omega-center'
import {BillingCenter,CollaborationCenter,productionRequest} from './production-center'
import { Batch8Center } from './batch8-center'
import { proposedTiers, summarizeUsage } from '../lib/saas-overview'
import { departments, enterpriseConnectors, departmentObjective } from '../lib/departments'
import { marketBriefObjective, marketBriefModes, type MarketBriefMode } from '../lib/market-brief'
import { McpCenter } from './mcp-center'
import { MarketingCenter } from './marketing-center'
import { CrmCenter } from './crm-center'
import { localRecognition } from './local-voice'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { account, type Access } from './access'
import { partners } from '../lib/hub'

const modules = [
  ['mission','Mission Control'],['omega','OMEGA Intelligence'],['saas','SaaS & Billing'],['departments','Enterprise Departments'],['advanced','Advanced Intelligence'],['crm','CRM & Sales'],['marketing','AI Marketing'],['reports','Intelligence Reports'],['swarm','Agent Swarm'],['graph','Knowledge Graph'],
  ['feed','Intelligence Feed'],['war','Competitive War Room'],['voice','NEXUS Ω LIVE'],['receptionist','AI Receptionist'],
  ['business','Business Operations'],['customer','Customer Center'],['workforce','Workforce Center'],
  ['solutions','Business Solutions'],['marketplace','Agent Marketplace'],['memory','Memory Center'],['evaluation','Evaluation Lab'],['security','Security Center'],
  ['cost','Cost & Performance'],['time','Time Machine'],['workflows','Workflow Automation'],['settings','Settings'],
 ] as const
export type ModuleKey=(typeof modules)[number][0]
const centerModules:Record<string,ModuleKey>={C01:'mission',C02:'voice',C03:'voice',C04:'swarm',C05:'mission',C06:'business',C07:'cost',C08:'customer',C09:'memory',C10:'evaluation',C12:'evaluation',C13:'advanced',C16:'security',C18:'reports',C19:'time',C20:'workflows',C21:'advanced',C22:'marketplace',C23:'security',C24:'reports',C25:'cost'}
async function nexus(access: Access, path: string, body?: object) {
  const response = await fetch(path,{
    method: body?'POST':'GET',
    headers:{
      'Content-Type':'application/json','X-Nexus':'hub',
      'X-Nexus-Account':String(access.user.id),'X-Nexus-Office':access.office,
    },
    ...(body?{body:JSON.stringify(body)}:{}),
  })
  const value=await response.json()
  if(!response.ok)throw Error(value.error||'unavailable')
  return value
}

export default function CommandCenter({access,data,company,initialModule='mission',onCompanySwitch}:{access:Access;data:any;company:any;initialModule?:ModuleKey;onCompanySwitch?:(office:string,module:ModuleKey)=>void}) {
  const [active,setActive]=useState<ModuleKey>(initialModule)
  const switchCompany=(office:string)=>{if(access.user.memberships.some(m=>m.office===office&&m.role==='manager')&&office!==access.office){if(onCompanySwitch)onCompanySwitch(office,active);else access.select(office)}}
  const [liveWorkspace,setLiveWorkspace]=useState<LiveWorkspace>('conversation')
  useEffect(()=>{if(active==='voice')setLiveWorkspace('conversation')},[active,access.office,access.user.id])
  const [liveSnapshot,setLiveSnapshot]=useState<{owner:string;data:LiveSnapshot}|null>(null)
  const [liveRefresh,setLiveRefresh]=useState(0)
  const [collapsed,setCollapsed]=useState(false)
  const [moduleQuery,setModuleQuery]=useState('')
  const [objective,setObjective]=useState('')
  const [marketQuery,setMarketQuery]=useState('')
  const [marketBriefMode,setMarketBriefMode]=useState<MarketBriefMode>('competitive')
  const [manualMarket,setManualMarket]=useState({title:'',url:'',excerpt:''})
  const [marketProvider,setMarketProvider]=useState('')
  async function saveManualMarket(){
    setMarketBusy(true);setMarketMessage('')
    try{
      const data=await nexus(access,'/api/market',{op:'manual',title:manualMarket.title.trim(),url:manualMarket.url.trim(),excerpt:manualMarket.excerpt.trim(),confirmSource:true})
      setManualMarket({title:'',url:'',excerpt:''})
      setMarketMessage(data.alreadySaved?'Source already saved.':'Reviewed source saved to staff knowledge.')
      await refresh()
    }catch(err){setMarketMessage((err as Error).message)}
    finally{setMarketBusy(false)}
  }

  const [marketDays,setMarketDays]=useState(30)
  const [marketConsent,setMarketConsent]=useState(false)
  const [marketBusy,setMarketBusy]=useState(false)
  const [marketResults,setMarketResults]=useState<any[]>([])
  const [marketMessage,setMarketMessage]=useState('')
  const [marketSaved,setMarketSaved]=useState<string[]>([])
  const [marketExcerpts,setMarketExcerpts]=useState<Record<string,string>>({})
  useEffect(()=>{setMarketResults([]);setMarketConsent(false);setMarketSaved([]);setMarketExcerpts({});setMarketMessage('');setMarketProvider('');setManualMarket({title:'',url:'',excerpt:''})},[access.office,access.user.id])
  async function researchMarket(){
    setMarketBusy(true);setMarketMessage('');setMarketProvider('');setMarketResults([]);setMarketExcerpts({});setMarketSaved([])
    try{
      const value=await nexus(access,'/api/market',{op:'search',query:marketQuery.trim(),days:marketDays,confirmPublic:true})
      setMarketResults(value.articles);setMarketProvider(value.provider)
      setMarketMessage(value.articles.length?`${value.articles.length} public news headlines found. Review before saving.`:'No matching headlines found. Try a broader public query.')
    }catch(err){setMarketMessage((err as Error).message==='market_search_unavailable'?'Both news indexes are temporarily unavailable. Try again later or use the manual source form below.':(err as Error).message)}
    finally{setMarketBusy(false);setMarketConsent(false)}
  }
  async function saveMarketSource(article:any){
    setMarketBusy(true);setMarketMessage('')
    try{
      const result=await nexus(access,'/api/market',{op:'save',receipt:article.receipt,excerpt:marketExcerpts[article.url]||'',confirmSource:true})
      setMarketSaved(items=>[...items,article.url])
      setMarketMessage(result.alreadySaved?'Source already saved in this workspace.':'Source saved in staff knowledge. Launch a mission to analyze the evidence.')
      await refresh()
    }catch(err){setMarketMessage((err as Error).message)}
    finally{setMarketBusy(false)}
  }
  const [reportQuery,setReportQuery]=useState('')
  const [reportFilter,setReportFilter]=useState('all')
  const [exporting,setExporting]=useState('')
  const [reportMessage,setReportMessage]=useState('')
  async function exportReport(id:string,format:'docx'|'html'|'txt'|'pdf'|'xlsx'|'pptx'){
    setExporting(id);setReportMessage('')
    try{
      const result=await nexus(access,'/api/intelligence',{op:'exportReport',missionId:id,format})
      const bytes=Uint8Array.from(atob(result.base64),c=>c.charCodeAt(0))
      const url=URL.createObjectURL(new Blob([bytes],{type:result.mime}))
      const link=document.createElement('a');link.href=url;link.download=result.fileName
      document.body.appendChild(link);link.click();link.remove()
      setTimeout(()=>URL.revokeObjectURL(url),10000)
      setReportMessage(format==='html'?'Print-ready HTML downloaded. Open it and choose Print → Save as PDF.':'Report downloaded.')
    }catch(err){setReportMessage((err as Error).message)}
    finally{setExporting('')}
  }

  const [missions,setMission]=useState<any[]>([])
  const [events,setEvents]=useState<any[]>([])
  const [enterprise,setEnterprise]=useState<any>({})
  const [learningData,setLearningData]=useState<any>({feedback:[],datasets:[],versions:[],runs:[],budget:null})
  const [automationData,setAutomationData]=useState<any>({workflows:[],runs:[]})
  const [workflowDraft,setWorkflowDraft]=useState({name:'',trigger:'manual' as 'manual'|'booking.created'|'booking.cancelled'|'scheduled',title:'',scheduleAt:'',withinHours:'',action:'create_review_task' as 'create_review_task'|'operations_snapshot'|'ai_mission',objective:'',repeat:'once' as 'once'|'daily'|'weekly'})
  const [automationMessage,setAutomationMessage]=useState('')
  const [budgetDraft,setBudgetDraft]=useState('')
  const [replay,setReplay]=useState<any>(null)
  const [replayIndex,setReplayIndex]=useState(0)
  const [replayPlaying,setReplayPlaying]=useState(false)
  const [telemetryStatus,setTelemetryStatus]=useState<'connecting'|'live'|'reconnecting'>('connecting')
  const [marketplace,setMarketplace]=useState<any[]>([])
  const [knowledgeSources,setKnowledgeSources]=useState<any[]>([])
  const [selectedAgentId,setSelectedAgentId]=useState('')
  const [agentDraft,setAgentDraft]=useState({enabled:false,instructions:'',languages:['en'],knowledgeSources:[] as string[],usageLimit:100,costLimitUsd:25,humanEscalation:true})
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [receptionist,setReceptionist]=useState<any>(null)
  const [receptionistError,setReceptionistError]=useState('')
  useEffect(()=>{
    if(active!=='receptionist')return
    let current=true
    setReceptionist(null);setReceptionistError('')
    const load=()=>nexus(access,'/api/platform',{op:'receptionistOverview'}).then(data=>{if(current){setReceptionist(data);setReceptionistError('')}}).catch(err=>{if(current)setReceptionistError(err.message)})
    void load()
    const timer=setInterval(load,10000)
    return()=>{current=false;clearInterval(timer)}
  },[active,access.office,access.user.id])
  const [voice,setVoice]=useState(false)
  const [predictionEnabled,setPredictionEnabled]=useState(false)
  const [predictionStatus,setPredictionStatus]=useState('idle')
  const [semanticState,setSemanticState]=useState<SemanticState|null>(null)
  const [recognitionConfidence,setRecognitionConfidence]=useState<number|null>(null)
  const [sensitivity,setSensitivity]=useState(1)
  const [responseLength,setResponseLength]=useState<'brief'|'normal'|'detailed'>('brief')
  const [speechSpeed,setSpeechSpeed]=useState(1)
  const [reviewRequired,setReviewRequired]=useState(false)
  const reviewRef=useRef(false)
  const [inference,setInference]=useState<VoiceInference|null>(null)
  const [hierarchicalMemory,setHierarchicalMemory]=useState(false)
  const [recognitionMode,setRecognitionMode]=useState<VoiceRecognitionMode>('accuracy')
  const [voiceAttachment,setVoiceAttachmentState]=useState<{id:string;name:string}|null>(null)
  const voiceAttachmentRef=useRef<{id:string;name:string}|null>(null)
  const setVoiceAttachment=(value:{id:string;name:string}|null)=>{voiceAttachmentRef.current=value;setVoiceAttachmentState(value)}
  const [voiceAttachmentMessage,setVoiceAttachmentMessage]=useState('')
  const [recognitionNotice,setRecognitionNotice]=useState<string|null>(null)
  const [workspaceKnowledge,setWorkspaceKnowledge]=useState(false)
  const [alternateTranscript,setAlternateTranscript]=useState('')
  const gateRef=useRef(new InterruptionGate()),captureDuringPlayback=useRef(false),interruptionAccepted=useRef(false)
  const speculativeRef=useRef<SpeculativePreparation<{ticket:string;inference:VoiceInference|null}>|null>(null)
  const [voicePaused,setVoicePaused]=useState(false)
  const voicePausedRef=useRef(false),voiceStartingRef=useRef(false)
  const recoveryRef=useRef(new VoiceCaptureRecovery())
  const recognitionFailureRef=useRef(false)
  const [headset,setHeadset]=useState(false)
  const headsetRef=useRef(false)
  const playbackTextRef=useRef('')
  const [memoryTurns,setMemoryTurns]=useState(8)
  const [memoryMinutes,setMemoryMinutes]=useState(60)
  const [voiceLang,setVoiceLang]=useState('en-US')
  const [voiceInput,setVoiceInput]=useState('')
  const [voicePending,setVoicePending]=useState(false)
  const [voicePhase,setVoicePhase]=useState('Ready')
  const [voiceLatency,setVoiceLatency]=useState<number|null>(null)
  const [voiceVerification,setVoiceVerification]=useState<string|null>(null)
  const [voiceFirstToken,setVoiceFirstToken]=useState<number|null>(null)
  const [voiceFirstAudio,setVoiceFirstAudio]=useState<number|null>(null)
  const voiceAbortRef=useRef<AbortController|null>(null)
  const kokoroRef=useRef(false)
  const [voiceLevel,setVoiceLevel]=useState(0)
  const [voiceAsrLatency,setVoiceAsrLatency]=useState<number|null>(null)
  const speechStartRef=useRef<number|null>(null)
  const [voiceDraft,setVoiceDraft]=useState<any>(null)
  const pendingVoiceActionRef=useRef(false)
  const [voiceActionResult,setVoiceActionResult]=useState('')
  const [voiceAppointments,setVoiceAppointments]=useState<any[]>([])
  const [voiceEngine,setVoiceEngine]=useState('Not connected')
  const [voiceAuto,setVoiceAuto]=useState(true)
  const voiceAutoRef=useRef(true)
  const voiceInFlightRef=useRef(false)
  const micRunningRef=useRef(false)
  const speechBufferRef=useRef('')
  const voiceContinuationRef=useRef('')
  const [voicePatience,setVoicePatience]=useState<'balanced'|'patient'>('patient')
  const micAllowedRef=useRef(false)
  const voiceHistoryRef=useRef<string|undefined>(undefined)
  const [uploadedImage,setUploadedImage]=useState<{id:string;name:string;mime:string}|null>(null)
  const [imageDescription,setImageDescription]=useState('')
  const [editingProfile,setEditingProfile]=useState(false)
  const [profileMessage,setProfileMessage]=useState('')
  const [profileDraft,setProfileDraft]=useState({agents:'',workflows:'',services:'',receptionist:''})
  const [transcript,setTranscript]=useState<{speaker:string;text:string}[]>([])
  const [feedbackDraft,setFeedbackDraft]=useState({prompt:'',response:'',rating:1 as -1|1,rationale:''})
  const [datasetDraft,setDatasetDraft]=useState({name:'',input:'',expected:'',forbidden:'',source:'',requireHandoff:false})
  const [compareBaseline,setCompareBaseline]=useState(false)
  const [promptDraft,setPromptDraft]=useState('')
  const [selectedDatasetId,setSelectedDatasetId]=useState('')
  const [selectedPromptVersionId,setSelectedPromptVersionId]=useState('')
  const [learningMessage,setLearningMessage]=useState('')
  const [documentMessage,setDocumentMessage]=useState('')
  const [memoryDraft,setMemoryDraft]=useState({content:'',kind:'long' as 'short'|'long'|'episodic',importance:50})
  const [selectedGraphEntity,setSelectedGraphEntity]=useState('')
  const recognitionRef=useRef<any>(null)
  const voiceSessionRef=useRef<string|null>(null)
  const voiceActiveRef=useRef(false)
  const speakingRef=useRef(false)
  const voiceTurnRef=useRef(0)

  async function refresh(){
    try{
      const [m,e,a,l,w,t]=await Promise.all([nexus(access,'/api/intelligence'),nexus(access,'/api/enterprise'),nexus(access,'/api/enterprise',{op:'agentList'}),nexus(access,'/api/learning',{op:'overview'}),nexus(access,'/api/automation',{op:'overview'}),nexus(access,'/api/enterprise',{op:'telemetry'})])
      setMission(m.missions||[]);setEvents(m.events||[]);setEnterprise({...e,...t});setMarketplace(a.agents||[]);setKnowledgeSources(a.knowledge||[]);setLearningData(l);setAutomationData(w)
      if(!selectedAgentId&&a.agents?.length)setSelectedAgentId(a.agents[0].id)
    }catch(err){setError((err as Error).message)}
  }
  useEffect(()=>{void refresh();const timer=setInterval(()=>void refresh(),15000);return()=>clearInterval(timer)},[access.office,access.user.id])
  useEffect(()=>{const profile=company?.industryProfile;if(profile)setProfileDraft({
    agents:profile.agents.join('\n'),workflows:profile.workflows.join('\n'),
    services:profile.services.join('\n'),receptionist:profile.receptionist.join('\n'),
  })},[company?.industryProfile])
  useEffect(()=>{
    const agent=marketplace.find((item)=>item.id===selectedAgentId)
    if(!agent)return
    const config=agent.configuration
    setAgentDraft({
      enabled:config?.enabled||false,instructions:config?.instructions||'',
      languages:config?.languages||['en'],knowledgeSources:config?.knowledgeSources||[],
      usageLimit:config?.usageLimit||100,costLimitUsd:config?.costLimitUsd??25,
      humanEscalation:config?.humanEscalation??true,
    })
  },[selectedAgentId])
  useEffect(()=>{
    if(!selectedDatasetId&&learningData.datasets?.length)setSelectedDatasetId(learningData.datasets[0].id)
    if(!selectedPromptVersionId&&learningData.versions?.length)setSelectedPromptVersionId(learningData.versions.find((version:any)=>version.status==='draft')?.id||learningData.versions[0].id)
  },[learningData,selectedDatasetId,selectedPromptVersionId])
  useEffect(()=>{
    if(learningData.budget&&budgetDraft==='')setBudgetDraft(Number(learningData.budget.monthlyLimitUsd).toFixed(2))
  },[learningData.budget,budgetDraft])
  useEffect(()=>()=>{if(voiceActiveRef.current||voiceStartingRef.current)void stopVoice()},[active,access.office,access.user.id])

  const agents=useMemo(()=>{
    const names=[...new Set(events.map((event)=>event.agent).filter(Boolean))]
    return names.map((name)=>({name,count:events.filter((event)=>event.agent===name).length,status:events.find((event)=>event.agent===name)?.status||'completed'}))
  },[events])
  const latencies=(enterprise.costs||[]).filter((r:any)=>r.latency_ms!==null&&r.latency_ms!==undefined&&Number.isFinite(Number(r.latency_ms))).map((r:any)=>Number(r.latency_ms)).sort((a:number,b:number)=>a-b)
  const p95=latencies.length?latencies[Math.ceil(latencies.length*.95)-1]:null
  const activeOrders=(data?.orders||[]).filter((order:any)=>!['closed','cancelled'].includes(order.stage))
  const completed=(data?.orders||[]).filter((order:any)=>order.stage==='closed')
  const assigned=activeOrders.filter((order:any)=>order.assignee)
  const graphNodes=enterprise.entities?.slice(0,24)||[]
  const graphNodePosition=(index:number)=>({x:12+(index*37)%76,y:18+(index*31)%64})
  const graphNodeIndex=new Map<string,number>(graphNodes.map((node:any,index:number)=>[String(node.id),index]))
  const graphRelations=(enterprise.relationships||[]).filter((relation:any)=>graphNodeIndex.has(relation.source_id)&&graphNodeIndex.has(relation.target_id))

  async function launch(){
    if(objective.trim().length<3||objective.trim().length>500)return
    setBusy(true);setError('')
    try{
      const result=await nexus(access,'/api/intelligence',{op:'create',objective:objective.trim()})
      setObjective('')
      await refresh()
      if(result.reason==='provider_unconfigured')setError('Mission queued. Configure an AI provider before execution.')
      else if(result.reason==='no_matching_authorized_knowledge')setError('Mission queued. Add authorized knowledge that matches this objective, then retry the existing queued mission.')
    }
    catch(err){await refresh();setError((err as Error).message)}finally{setBusy(false)}
  }
  async function missionAction(op:'approve'|'cancel'|'retryQueued',id:string){
    if(op==='cancel'&&!window.confirm('Cancel this mission and revoke its execution?'))return
    setBusy(true);setError('')
    try{const r=await nexus(access,'/api/intelligence',{op,id});await refresh();if(r.reason==='no_matching_authorized_knowledge')setError('Still missing matching knowledge. Upload a relevant document and retry this same mission.');else if(r.reason==='provider_unconfigured')setError('Configure a provider before retrying.')} catch(err){setError((err as Error).message)}finally{setBusy(false)}
  }
  async function learningAction(body:object){
    setBusy(true);setLearningMessage('')
    try{
      const result=await nexus(access,'/api/learning',body)
      setLearningMessage(result.status?`Offline evaluation ${result.status}: ${(result.score*100).toFixed(0)}% passed (${result.passed}/${result.total}).`:'Saved.')
      await refresh()
      return result
    }catch(err){setLearningMessage((err as Error).message);return null}
    finally{setBusy(false)}
  }
  async function automationAction(body:object){
    setBusy(true);setAutomationMessage('')
    try{
      const result=await nexus(access,'/api/automation',body)
      setAutomationMessage(result.missionId?'Mission created · '+(result.missionStatus||'queued')+(result.reason?' · '+result.reason:''):'Workflow update saved.')
      await refresh()
    }catch(err){setAutomationMessage((err as Error).message)}
    finally{setBusy(false)}
  }
  async function loadReplay(missionId:string){
    setReplayPlaying(false)
    try{
      const result=await nexus(access,'/api/intelligence',{op:'replay',missionId})
      setReplay(result)
      setReplayIndex(0)
    }catch(err){setError((err as Error).message)}
  }
  async function ingestFile(file:File){
    setBusy(true);setDocumentMessage('')
    try{
      if(file.size>1024*1024)throw Error('File exceeds 1 MB. Use a short or compressed clip.')
      const dataUrl=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader()
        reader.onerror=()=>reject(Error('file_read_failed'))
        reader.onload=()=>typeof reader.result==='string'?resolve(reader.result.split(',')[1]||''):reject(Error('file_read_failed'))
        reader.readAsDataURL(file)
      })
      const mime=file.type||({pdf:'application/pdf',txt:'text/plain',csv:'text/csv',json:'application/json',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}[file.name.split('.').pop()?.toLowerCase()||'']||'')
      if(!mime)throw Error('file_type_unsupported')
      const uploaded=await nexus(access,'/api/enterprise',{op:'upload',name:file.name,mime,data:dataUrl})
      setUploadedImage(/^(image|audio|video)\//.test(mime)?{id:uploaded.id,name:file.name,mime}:null)
      setImageDescription('')
      if(uploaded.extractedText){
        await nexus(access,'/api/platform',{op:'knowledge',title:file.name,text:uploaded.extractedText,audience:'staff'})
        setDocumentMessage(`Extracted and added "${file.name}" to staff knowledge.`)
      }else setDocumentMessage(uploaded.analysis)
      await refresh()
    }catch(err){setDocumentMessage((err as Error).message)}
    finally{setBusy(false)}
  }
  function resumeMic(){
    const recognition=recognitionRef.current
    if(!recognition||!captureAllowed({active:voiceActiveRef.current,paused:voicePausedRef.current,enabled:micAllowedRef.current,running:micRunningRef.current,pendingAction:pendingVoiceActionRef.current,working:voiceInFlightRef.current,speaking:speakingRef.current,headset:headsetRef.current&&recognition.localBargeIn}))return
    try{gateRef.current.reset();interruptionAccepted.current=false;captureDuringPlayback.current=speakingRef.current||voiceInFlightRef.current;micRunningRef.current=true;recognition.start();setVoicePhase(speakingRef.current?'Speaking — headset listening':'Listening')}catch{micRunningRef.current=false;if(!recoveryRef.current.schedule(resumeMic,true))setVoicePhase('Microphone unavailable — use Resume or type instead')}
  }
  function stopMic(){
    recoveryRef.current.cancel();speechBufferRef.current='';speculativeRef.current?.cancel()
    if(micRunningRef.current)try{recognitionRef.current?.abort()}catch{}
  }
  async function stopVoice(){
    const interrupted=speakingRef.current
    voiceActiveRef.current=false
    voicePausedRef.current=false;setVoicePaused(false);recoveryRef.current.reset()
    micAllowedRef.current=false
    voiceInFlightRef.current=false
    setVoice(false);setVoicePending(false);setVoiceAttachment(null);setVoiceAttachmentMessage('');setVoicePhase('Ready');setInference(null);setAlternateTranscript('')
    voiceContinuationRef.current='';voiceHistoryRef.current=undefined;setSemanticState(null);setPredictionStatus('idle');setReviewRequired(false);reviewRef.current=false
    voiceTurnRef.current++
    voiceAbortRef.current?.abort();voiceAbortRef.current=null;pendingVoiceActionRef.current=false;setVoiceDraft(null);setVoiceLevel(0);setVoiceAppointments([])
    stopMic();micRunningRef.current=false;recognitionRef.current=null
    window.speechSynthesis?.cancel()
    speakingRef.current=false
    const session=voiceSessionRef.current
    voiceSessionRef.current=null
    if(session)try{await nexus(access,'/api/enterprise',{op:'voiceEnd',id:session,interrupted})}catch(err){setError((err as Error).message)}
  }
  async function attachVoiceFile(file:File){
    if(!voiceActiveRef.current||voiceInFlightRef.current||file.size>1024*1024){setVoiceAttachmentMessage('Start a session and choose a file no larger than 1 MB.');return}
    if(!window.confirm('Store this file encrypted in your workspace and include its extracted text or unverified analysis in future requests for this session?'))return
    const ticket=voiceTurnRef.current,session=voiceSessionRef.current
    setVoiceAttachmentMessage('Processing attachment…')
    try{
      const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
      const mime=file.type||({'pdf':'application/pdf','docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','txt':'text/plain','csv':'text/csv','json':'application/json'} as Record<string,string>)[file.name.split('.').pop()?.toLowerCase()||'']
      if(!mime)throw Error('Unsupported file type')
      const uploaded=await nexus(access,'/api/enterprise',{op:'upload',name:file.name,mime,data:btoa(binary)})
      if(!uploaded.extractedText){if(!/^(image|audio|video)\//.test(mime))throw Error('No extractable text; file stored encrypted');await nexus(access,'/api/enterprise',{op:mime.startsWith('image/')?'imageAnalyze':'mediaAnalyze',id:uploaded.id})}
      if(ticket!==voiceTurnRef.current||session!==voiceSessionRef.current){if(session===voiceSessionRef.current)setVoiceAttachmentMessage('Stored encrypted, but not attached because the conversation advanced.');return}
      setVoiceAttachment({id:uploaded.id,name:file.name});setVoiceAttachmentMessage('Attached content is untrusted evidence; ask a question about it.')
    }catch(e){if(session===voiceSessionRef.current)setVoiceAttachmentMessage((e as Error).message)}
  }
  async function voiceAsk(text:string){
    text=text.trim()
    if(!text||!voiceActiveRef.current||voicePausedRef.current||voiceInFlightRef.current||pendingVoiceActionRef.current)return
    if(text.length>2000){setVoicePhase('Transcript is too long — edit to 2,000 characters before sending');return}
    voiceContinuationRef.current=''
    const previewId=speculativeRef.current?.confirm(text)?.ticket
    reviewRef.current=false;setReviewRequired(false);setSemanticState(null);setInference(null);setAlternateTranscript('')
    voiceInFlightRef.current=true
    playbackTextRef.current=''
    stopMic()
    window.speechSynthesis?.cancel()
    speakingRef.current=false
    const turn=++voiceTurnRef.current
    const started=performance.now()
    setVoiceLatency(null);setVoiceVerification(null);setVoiceFirstToken(null);setVoiceFirstAudio(null)
    voiceAbortRef.current?.abort();const abort=new AbortController();voiceAbortRef.current=abort
    setVoicePending(true);setVoicePhase('Processing question');setVoiceInput('')
    setTranscript(items=>[...items,{speaker:'you',text}].slice(-40))
    try{
      const action=await productionRequest(access,'/api/voice/actions',{op:'prepare',sessionId:voiceSessionRef.current,text},abort.signal)
      if(abort.signal.aborted||turn!==voiceTurnRef.current)return
      if(action.matched){pendingVoiceActionRef.current=true;setVoiceDraft(action);setVoicePhase('Review and confirm operation');stopMic();return}
      const requestVoice=()=>fetch('/api/voice/chat',{method:'POST',headers:{'Content-Type':'application/json','X-Nexus':'hub','X-Nexus-Account':String(access.user.id),'X-Nexus-Office':access.office},body:JSON.stringify({id:voiceSessionRef.current,text,memoryTurns,memoryMinutes,hierarchicalMemory,responseLength,workspaceKnowledge,...(voiceAttachmentRef.current?{attachmentId:voiceAttachmentRef.current.id}:{}),...(previewId?{previewId}:{})}),signal:abort.signal})
      let response=await requestVoice()
      for(let attempt=0;attempt<2&&response.status===409&&!abort.signal.aborted;attempt++){
        const conflict=await response.clone().json().catch(()=>null)
        if(conflict?.error!=='voice_turn_active')break
        await response.body?.cancel();await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)))
        if(abort.signal.aborted)return
        response=await requestVoice()
      }
      if(response.ok&&response.body){
        let answer='',buffer='',speech='',first=true,firstAudio=true,done=false
        const reader=response.body.getReader(),decoder=new TextDecoder()
        let playback=Promise.resolve()
        const speak=(value:string)=>{
          if(!value.trim()||abort.signal.aborted||turn!==voiceTurnRef.current)return
          playbackTextRef.current=(playbackTextRef.current+' '+value).slice(-12000)
          if(!headsetRef.current)stopMic()
          if(kokoroRef.current&&['en-US','fr-FR','es-ES','es-US'].includes(voiceLang)){
            const chunks=value.match(/[\s\S]{1,450}/g)||[]
            speakingRef.current=true;setVoicePhase('Speaking (local Kokoro)')
            for(const chunk of chunks)playback=playback.then(async()=>{
              if(abort.signal.aborted||turn!==voiceTurnRef.current)return
              const r=await fetch('/api/voice/tts',{method:'POST',headers:{'Content-Type':'application/json','X-Nexus':'hub','X-Nexus-Account':String(access.user.id),'X-Nexus-Office':access.office},body:JSON.stringify({sessionId:voiceSessionRef.current,text:chunk}),signal:abort.signal})
              if(!r.ok)throw Error('Local Kokoro unavailable')
              const url=URL.createObjectURL(await r.blob())
              if(abort.signal.aborted){URL.revokeObjectURL(url);return}
              await new Promise<void>((resolve,reject)=>{
                const player=new Audio(url);player.playbackRate=speechSpeed
                let ended=false;const timer=setTimeout(()=>finish(Error('Audio playback timeout')),45000)
                const finish=(error?:Error)=>{if(ended)return;ended=true;clearTimeout(timer);abort.signal.removeEventListener('abort',cancel);player.pause();player.removeAttribute('src');URL.revokeObjectURL(url);error?reject(error):resolve()}
                const cancel=()=>finish()
                abort.signal.addEventListener('abort',cancel,{once:true})
                player.onplaying=()=>{if(turn===voiceTurnRef.current&&firstAudio){firstAudio=false;setVoiceFirstAudio(Math.round(performance.now()-started))}}
                player.onended=()=>finish();player.onerror=()=>finish(Error('Audio playback failed'));void player.play().catch(()=>finish(Error('Audio playback unavailable')))
              })
            }).catch(()=>{if(!abort.signal.aborted&&turn===voiceTurnRef.current)setVoicePhase('Local TTS unavailable — text displayed')})
            return
          }
          if(!('speechSynthesis' in window))return
          const voices=window.speechSynthesis.getVoices().filter(v=>v.localService&&v.lang.toLowerCase().startsWith(voiceLang.split('-')[0].toLowerCase()))
          const preferred=voices.find(v=>/premium|enhanced|natural/i.test(v.name))||voices[0]
          if(!preferred)return
          const utterance=new SpeechSynthesisUtterance(value);utterance.lang=voiceLang;utterance.voice=preferred;utterance.rate=speechSpeed
          utterance.onstart=()=>{if(turn===voiceTurnRef.current&&firstAudio){firstAudio=false;setVoiceFirstAudio(Math.round(performance.now()-started))}}
          speakingRef.current=true;setVoicePhase('Speaking')
          playback=playback.then(()=>new Promise<void>(resolve=>{
            if(abort.signal.aborted||turn!==voiceTurnRef.current){resolve();return}
            let ended=false;const timer=setTimeout(()=>{finish();window.speechSynthesis.cancel()},45000)
            const finish=()=>{if(ended)return;ended=true;clearTimeout(timer);abort.signal.removeEventListener('abort',finish);resolve()}
            abort.signal.addEventListener('abort',finish,{once:true});utterance.onend=finish;utterance.onerror=finish;window.speechSynthesis.speak(utterance)
          }))
        }
        setTranscript(items=>[...items,{speaker:'nexus',text:''}].slice(-40))
        resumeMic()
        try{
          while(true){const part=await reader.read();if(part.done)break;if(abort.signal.aborted||turn!==voiceTurnRef.current)return
            buffer+=decoder.decode(part.value,{stream:true});let i:number
            while((i=buffer.indexOf('\n'))>=0){
              const event=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1)
              if(event.type==='delta'){if(first){first=false;setVoiceFirstToken(Math.round(performance.now()-started))}answer+=event.text;speech+=event.text
                setTranscript(items=>[...items.slice(0,-1),{speaker:'nexus',text:answer}])
                const m=/[.!?](?:\s|$)/.exec(speech);if(m){const end=m.index+m[0].length;speak(speech.slice(0,end));speech=speech.slice(end)}
              }else if(event.type==='done'){done=true;setVoiceVerification(event.deterministic?String(event.verification?.status||'computed_from_supplied_inputs'):null);speak(speech);speech='';setVoiceLatency(Math.round(performance.now()-started))}
              else if(event.type==='error')throw Error(event.error)
            }
          }
          if(!done)throw Error('Voice stream ended before completion')
          await playback;if(turn===voiceTurnRef.current){speakingRef.current=false;resumeMic()}
        }finally{await reader.cancel().catch(()=>{})}
        return
      }
      if(response.status!==503||voiceAttachmentRef.current)throw Error((await response.json()).error||'voice_stream_unavailable')
      const result=await productionRequest(access,'/api/assistant',{question:text,voice:true,language:voiceLang.split('-')[0],provider:access.office,history:memoryTurns?voiceHistoryRef.current:undefined},abort.signal)
      if(turn!==voiceTurnRef.current||!voiceActiveRef.current)return
      setVoiceLatency(Math.round(performance.now()-started))
      voiceHistoryRef.current=result.history
      setTranscript(items=>[...items,{speaker:'nexus',text:result.answer+(result.mode==='records'||result.mode==='fallback'?' [Record lookup; model unavailable]':'')}].slice(-40))
      if('speechSynthesis' in window){
        const utterance=new SpeechSynthesisUtterance(result.answer)
        utterance.lang=voiceLang;utterance.rate=speechSpeed
        const voices=window.speechSynthesis.getVoices().filter(v=>v.localService&&v.lang.toLowerCase().startsWith(voiceLang.split('-')[0].toLowerCase()))
        const preferred=voices.find(v=>/premium|enhanced|natural/i.test(v.name))||voices.find(v=>v.lang===voiceLang)||voices[0]
        if(!preferred)return
        utterance.voice=preferred
        speakingRef.current=true;setVoicePhase('Speaking')
        const timer=setTimeout(()=>{done();window.speechSynthesis.cancel()},45000)
        const done=()=>{clearTimeout(timer);abort.signal.removeEventListener('abort',done);if(turn===voiceTurnRef.current){speakingRef.current=false;resumeMic()}}
        abort.signal.addEventListener('abort',done,{once:true});utterance.onend=done;utterance.onerror=done
        window.speechSynthesis.speak(utterance)
      }
    }catch(err){
      if(turn===voiceTurnRef.current){
        setTranscript(items=>[...items,{speaker:'nexus',text:'Request failed: '+(err as Error).message}].slice(-40))
        setVoicePhase('Request failed — retry')
      }
    }finally{
      if(turn===voiceTurnRef.current){voiceInFlightRef.current=false;setVoicePending(false);if(!pendingVoiceActionRef.current){if(!speakingRef.current)setVoicePhase('Ready');recoveryRef.current.schedule(resumeMic)}}
    }
  }
  async function startVoice(){
    const Recognition=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition
    if(voiceActiveRef.current||voiceStartingRef.current)return
    voiceStartingRef.current=true
    const startTicket=++voiceTurnRef.current
    try{
      const session=await nexus(access,'/api/enterprise',{op:'voiceStart',language:voiceLang})
      if(startTicket!==voiceTurnRef.current){await nexus(access,'/api/enterprise',{op:'voiceEnd',id:session.id,interrupted:true});return}
      voiceSessionRef.current=session.id;kokoroRef.current=!!session.kokoro;setVoiceDraft(null);setVoiceLevel(0);setVoiceAsrLatency(null);setVoiceActionResult('')
      setVoiceLatency(null)
      const selectedRecognition=selectVoiceRecognition(recognitionMode,session)
      setVoiceEngine(selectedRecognition.engine);setRecognitionNotice(selectedRecognition.notice)
      voiceHistoryRef.current=undefined;voiceInFlightRef.current=false
      voiceContinuationRef.current='';setTranscript([]);setVoiceInput('');setVoicePhase('Ready');setSemanticState(null);setRecognitionConfidence(null);setReviewRequired(false);reviewRef.current=false
      speculativeRef.current=predictionEnabled?new SpeculativePreparation(async (text,signal)=>{const r=await productionRequest(access,'/api/voice/preview',{id:session.id,text,memoryTurns,memoryMinutes,hierarchicalMemory},signal);return {ticket:String(r.ticket),inference:r.inference as VoiceInference|null}},status=>{setPredictionStatus(status);if(status!=='ready')setInference(null)},650,(text,value)=>{setInference(value.inference||null);if(value.inference)recognitionRef.current?.applyInference?.(text,value.inference.completion)}):null
      voiceActiveRef.current=true;voicePausedRef.current=false;setVoicePaused(false);recoveryRef.current.reset();setVoice(true)
      if(!session.localTranscription && !session.streamingTranscription && !Recognition){setVoicePhase('Microphone unavailable — type instead');return}
      if(!window.confirm((session.localTranscription||session.streamingTranscription)?'Send microphone audio to this workspace server for local transcription?':'Your browser speech service may process audio remotely. Continue?')){setVoicePhase('Microphone not enabled — type instead');return}
      const recognition=(session.localTranscription||session.streamingTranscription)?localRecognition(async (data,signal)=>{
        const result=await productionRequest(access,'/api/enterprise',{op:'voiceTranscribe',id:session.id,data},signal)
        return String(result.text||'')
      },()=>{
        speechStartRef.current=performance.now();setVoiceLevel(0.15)
        // Do not cancel on an energy spike: wait for a non-echo final transcript.
      },selectedRecognition.streaming?{id:session.id,office:access.office,uid:access.user.id}:undefined,level=>setVoiceLevel(level),session.localTranscription?()=>{setVoiceEngine('Local Whisper — streaming unavailable');speculativeRef.current?.cancel()}:undefined,sensitivity,selectedRecognition.verify,voicePatience):new Recognition()
      recognition.localBargeIn=Boolean(session.localTranscription||session.streamingTranscription)
      if(!session.localTranscription&&!session.streamingTranscription){recognition.continuous=false;recognition.interimResults=true;recognition.lang=voiceLang}
      let previousPartial='',revision=0
      recognition.onresult=(event:any)=>{
        if((speakingRef.current||voiceInFlightRef.current)&&!headsetRef.current)return
        let final='',interim='',confidence:number|undefined
        for(let i=0;i<event.results.length;i++){
          const result=event.results[i]
          if(result.isFinal){final+=result[0].transcript+' ';if(Number.isFinite(result[0].confidence)&&result[0].confidence>0)confidence=result[0].confidence}
          else interim+=result[0].transcript+' '
        }
        const joined=joinVoiceDraft(voiceContinuationRef.current,final+interim)
        const partial=joined.text.slice(0,2000)
        if(partial!==previousPartial)setInference(null);const semantic=semantics(partial,previousPartial,++revision);previousPartial=partial;setSemanticState(semantic);setRecognitionConfidence(confidence??null)
        if(interim.trim()&&!voiceContinuationRef.current&&!speakingRef.current&&!voiceInFlightRef.current)speculativeRef.current?.update(partial)
        if(final.trim()){reviewRef.current=Boolean(event.needsReview)||Boolean(voiceContinuationRef.current)||joined.overflow||new SemanticEndpoint().review(final,final.length>=2000,confidence);setReviewRequired(reviewRef.current)}
        if(headsetRef.current&&(captureDuringPlayback.current||speakingRef.current||voiceInFlightRef.current)){
          if(final.trim()&&resemblesPlayback(final,playbackTextRef.current)){speechBufferRef.current='';return}
          if(!interruptionAccepted.current){
            if(!gateRef.current.observe(partial,playbackTextRef.current,!!final.trim())){speechBufferRef.current='';return}
            interruptionAccepted.current=true
            if(speakingRef.current||voiceInFlightRef.current)interruptVoice(false)
          }
        }
        setAlternateTranscript(typeof event.alternative==='string'?event.alternative.slice(0,2000):'')
        speechBufferRef.current=final.trim()?joined.text:'';if(final.trim()&&speechStartRef.current!==null){setVoiceAsrLatency(Math.round(performance.now()-speechStartRef.current));speechStartRef.current=null}
        if(joined.overflow){reviewRef.current=true;setReviewRequired(true)}
        setVoiceInput(joined.text)
      }
      recognition.onerror=(event:any)=>{
        speculativeRef.current?.cancel();if(event.error==='aborted'||event.error==='no-speech')return
        if(['not-allowed','service-not-allowed','audio-capture'].includes(event.error)){micAllowedRef.current=false;setVoicePhase('Microphone unavailable — use Resume or type instead');return}
        recognitionFailureRef.current=true;setVoicePhase('Recognition interrupted — reconnecting')
      }
      recognition.onend=()=>{
        micRunningRef.current=false;previousPartial=''
        if(!voiceActiveRef.current||voicePausedRef.current||!micAllowedRef.current)return
        if(recognitionFailureRef.current){recognitionFailureRef.current=false;if(!recoveryRef.current.schedule(resumeMic,true))setVoicePhase('Recognition unavailable — use Resume');return}
        if(voiceInFlightRef.current&&!headsetRef.current)return
        if(speakingRef.current){if(headsetRef.current&&recognition.localBargeIn)recoveryRef.current.schedule(resumeMic);return}
        const text=speechBufferRef.current.trim()
        if(text)voiceContinuationRef.current=''
        speechBufferRef.current=''
        if(text){
          recoveryRef.current.reset();if(voiceAutoRef.current&&!reviewRef.current)void voiceAsk(text)
          else {speculativeRef.current?.cancel();setVoicePhase(text.length>2000?'Transcript too long — edit before sending':reviewRef.current?'Uncertain or unfinished speech — continue speaking or review, then Send':'Review transcript, then Send')}
        }else if(voiceAutoRef.current)recoveryRef.current.schedule(resumeMic)
        else setVoicePhase('Ready — select Listen again')
      }
      recognitionRef.current=recognition
      micAllowedRef.current=true
      resumeMic()
    }catch(err){if(voiceSessionRef.current)await stopVoice();setError((err as Error).message)}finally{voiceStartingRef.current=false}
  }
  function interruptVoice(restart=true){speculativeRef.current?.cancel();voiceTurnRef.current++;voiceAbortRef.current?.abort();voiceInFlightRef.current=false;setVoicePending(false);window.speechSynthesis?.cancel();speakingRef.current=false;if(restart){stopMic();recoveryRef.current.schedule(resumeMic)}setVoicePhase('Interrupted')}
  function pauseVoice(){voicePausedRef.current=true;setVoicePaused(true);interruptVoice(false);stopMic();setVoicePhase('Paused')}
  function resumeVoice(){voicePausedRef.current=false;setVoicePaused(false);micAllowedRef.current=true;recoveryRef.current.reset();resumeMic()}
  useEffect(()=>{
    if(!replayPlaying||!replay?.events?.length)return
    const timer=setTimeout(()=>{
      setReplayIndex((index:number)=>{
        if(index>=replay.events.length-1){setReplayPlaying(false);return index}
        return index+1
      })
    },850)
    return()=>clearTimeout(timer)
  },[replayPlaying,replay,replayIndex])
  useEffect(()=>{
    if(active==='time'&&!replay&&missions.length)void loadReplay(missions[0].id)
  },[active,missions,replay])
  useEffect(()=>{
    if(!access.office||typeof EventSource==='undefined')return
    const stream=new EventSource(`/api/telemetry/stream?office=${encodeURIComponent(access.office)}${active==='voice'?'&operations=1':''}`)
    setTelemetryStatus('connecting')
    stream.addEventListener('operations',event=>{try{const snapshot=JSON.parse((event as MessageEvent).data);if(snapshot&&Number.isFinite(snapshot.at))setLiveSnapshot({owner:access.office+':'+access.user.id,data:snapshot})}catch{setError('Live operations snapshot could not be decoded.')}})
    stream.onopen=()=>setTelemetryStatus('live')
    stream.onerror=()=>setTelemetryStatus('reconnecting')
    stream.addEventListener('stream_error',()=>setTelemetryStatus('reconnecting'))
    stream.addEventListener('telemetry',(event)=>{
      try{
        const row=JSON.parse((event as MessageEvent).data)
        setEvents((previous:any[])=>[{
          id:row.id,missionId:row.missionId,agent:row.agent,type:row.type,status:row.status,
          startedAt:row.createdAt,completedAt:row.createdAt,
        },...previous.filter((item:any)=>item.id!==row.id)].slice(0,200))
      }catch{setError('Live telemetry event could not be decoded.')}
    })
    return()=>stream.close()
  },[access.office,access.user.id,active==='voice',liveRefresh])
  useEffect(()=>{setLiveSnapshot(null)},[access.office,access.user.id])

  const [advancedQuery,setAdvancedQuery]=useState('')
  const [advancedAgents,setAdvancedAgents]=useState<string[]>([])
  const [advancedResult,setAdvancedResult]=useState('')
  const [customName,setCustomName]=useState('')
  const [customInstructions,setCustomInstructions]=useState('')
  const [customId,setCustomId]=useState('')
  const [delegationId,setDelegationId]=useState('')
  const [approvedTools,setApprovedTools]=useState<{id:string;name:string;version:string}[]>([])
  useEffect(()=>{setApprovedTools([]);setAdvancedResult('')},[access.office,access.user.id])
  async function advancedAction(body:object){
    setBusy(true);setError('');setAdvancedResult('')
    try{const result=await nexus(access,'/api/enterprise',body);setAdvancedResult(JSON.stringify(result,null,2));if(Array.isArray(result.tools))setApprovedTools(result.tools);if('op' in body && body.op==='toolRevoke')setApprovedTools([])}
    catch(err){setError((err as Error).message)}finally{setBusy(false)}
  }
  const [departmentId,setDepartmentId]=useState<string>('executive')
  const [departmentDetail,setDepartmentDetail]=useState('')
  function render(){
    if(active==='saas')return <BillingCenter key={access.office+':'+access.user.id} access={access}/>

    if(active==='departments'){
      const d=departments.find(item=>item[0]===departmentId)||departments[0]
      const profile=marketplace.find(a=>a.id===d[2])
      const enabled=departments.filter(item=>marketplace.some(a=>a.id===item[2]&&a.configuration?.enabled)).length
      return <section className="ncc-panel"><h2>Enterprise Department Command Center</h2>
        <p>Manager workspace · department navigation and review preparation. Existing server permissions apply; department selection does not grant access.</p>
        <div className="ncc-cost-grid"><article><span>Department templates</span><b>{departments.length}</b></article><article><span>Enabled mapped profiles</span><b>{enabled}</b></article><article><span>Workspace missions loaded</span><b>{missions.length}</b></article></div>
        <div className="ncc-marketplace-cards">{departments.map(item=><button key={item[0]} className={'ncc-marketplace-card '+(d[0]===item[0]?'selected':'')} onClick={()=>{setDepartmentId(item[0]);setDepartmentDetail('')}}><strong>{item[1]}</strong><small>{item[4]}</small></button>)}</div>
        <h3>{d[1]}</h3><p>{profile?.name||d[2]} · {profile?.configuration?.enabled?'Enabled profile': 'Profile not enabled or unavailable'}</p>
        <p>{profile?.safety||'Manager review required.'}</p>
        <button onClick={()=>setActive(d[3])}>Open existing workspace module</button>
        <button onClick={()=>setActive('marketplace')}>Configure agent profiles</button>
        <label>Review objective<textarea maxLength={300} value={departmentDetail} onChange={e=>setDepartmentDetail(e.target.value)}/></label>
        <button disabled={!departmentDetail.trim()} onClick={()=>{setObjective(departmentObjective(d[0],departmentDetail));setDepartmentDetail('');setActive('mission')}}>Prepare mission draft</button>
        <button onClick={()=>setActive('workflows')}>Open workflow automation</button><button onClick={()=>setActive('feed')}>Open workspace activity</button>
        <Batch8Center key={access.office+':'+access.user.id+':departments'} access={access} mode="departments"/>
        <CollaborationCenter key={access.office+':'+access.user.id+':collaboration'} access={access}/>
      </section>
    }

    if(active==='advanced')return <section className="ncc-panel"><h2>Advanced Intelligence</h2>
      <label>Search query<input value={advancedQuery} maxLength={500} onChange={e=>setAdvancedQuery(e.target.value)}/></label>
      <button disabled={busy||!advancedQuery.trim()} onClick={()=>void advancedAction({op:'intelligenceSearch',query:advancedQuery})}>Graph-assisted knowledge search</button>
      <button disabled={busy||!advancedQuery.trim()} onClick={()=>void advancedAction({op:'memorySearch',query:advancedQuery})}>Search my memories</button>
      <button disabled={busy} onClick={()=>void advancedAction({op:'mcpCatalog'})}>Approved internal tools</button>
      <p>Internal workspace tools remain separate from external MCP servers.</p>
      <McpCenter key={access.office+':'+access.user.id} access={access}/>
      {approvedTools.map(tool=><article key={tool.id}><strong>{tool.name} v{tool.version}</strong><button disabled={busy||!advancedQuery.trim()} onClick={()=>void advancedAction({op:'toolRun',id:tool.id,input:{query:advancedQuery}})}>Run approved search</button><button disabled={busy} onClick={()=>void advancedAction({op:'toolRevoke',id:tool.id})}>Revoke tool (recent MFA required)</button></article>)}
      <h3>Agent collaboration plan (preview only)</h3>
      {marketplace.filter(a=>a.configuration?.enabled).map(a=><label key={a.id}><input type="checkbox" checked={advancedAgents.includes(a.id)} onChange={e=>setAdvancedAgents(old=>e.target.checked?[...old,a.id]:old.filter(id=>id!==a.id))}/>{a.name}</label>)}
      <button disabled={busy||!advancedAgents.length||advancedAgents.length>10} onClick={()=>void advancedAction({op:'agentPlanPreview',agents:advancedAgents})}>Preview sequential plan</button>
      <button onClick={()=>setActive('marketplace')}>Configure agent profiles</button>
      <Batch8Center key={access.office+':'+access.user.id+':agents'} access={access} mode="agents"/>
      <button disabled={busy} onClick={()=>void advancedAction({op:'mcpRequest',request:{jsonrpc:'2.0',id:1,method:'tools/list'}})}>MCP-format tool discovery</button>
      <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{advancedResult}</pre>
    </section>

    if(active==='marketing')return <><MarketingCenter key={access.office+':'+access.user.id} access={access}/><CreativeStudio key={access.office+':'+access.user.id} access={access}/></>
    if(active==='crm')return <CrmCenter key={access.office+':'+access.user.id} access={access}/>
    if(active==='marketplace'){
      const selected=marketplace.find((agent)=>agent.id===selectedAgentId)
      return <div className="ncc-marketplace-layout">
        <section className="ncc-panel ncc-marketplace-list"><div className="ncc-panel-head"><div><span>CONFIGURATION CATALOG</span><h2>Agent Marketplace</h2></div><strong>{marketplace.length} templates</strong></div>
          <p className="ncc-marketplace-note">Enabled profiles are applied to matching bounded mission phases only. Per-profile monthly call and cost limits are enforced before provider dispatch. Every mission still requires manager approval.</p>
          <div className="ncc-marketplace-cards">{marketplace.map((agent)=><button className={'ncc-marketplace-card '+(agent.id===selectedAgentId?'selected':'')} key={agent.id} onClick={()=>setSelectedAgentId(agent.id)}><span>{agent.category}</span><strong>{agent.name}</strong><small>{agent.configuration?.enabled?'Configured for future authorized use':'Not configured'}</small></button>)}</div>
        </section>
        {selected&&<section className="ncc-panel ncc-marketplace-config"><div className="ncc-panel-head"><div><span>{selected.category}</span><h2>{selected.name}</h2></div><label className="ncc-toggle"><input type="checkbox" checked={agentDraft.enabled} onChange={event=>setAgentDraft({...agentDraft,enabled:event.target.checked})}/>Enable profile</label></div>
          <div className="ncc-agent-detail">{selected.capabilities.map((capability:string)=><span key={capability}>{capability}</span>)}</div>
          <div className="ncc-agent-detail">{selected.toolPermissions.map((permission:string)=><span key={permission}>Permission: {permission}</span>)}</div>
          <p className="ncc-marketplace-note"><strong>Safety boundary:</strong> {selected.safety}</p>
          <label>Instructions<textarea rows={4} maxLength={4000} value={agentDraft.instructions} onChange={event=>setAgentDraft({...agentDraft,instructions:event.target.value})} placeholder="Optional organization-specific guidance"/></label>
          <fieldset className="ncc-agent-languages"><legend>Languages</legend>{[['en','English'],['fr','French'],['ht','Haitian Creole'],['es','Spanish']].map(([id,label])=><label key={id}><input type="checkbox" checked={agentDraft.languages.includes(id)} onChange={event=>setAgentDraft({...agentDraft,languages:event.target.checked?[...agentDraft.languages,id]:agentDraft.languages.filter(language=>language!==id)})}/>{label}</label>)}</fieldset>
          <fieldset className="ncc-agent-languages"><legend>Authorized knowledge sources</legend>{knowledgeSources.map(source=><label key={source.id}><input type="checkbox" checked={agentDraft.knowledgeSources.includes(source.id)} onChange={event=>setAgentDraft({...agentDraft,knowledgeSources:event.target.checked?[...agentDraft.knowledgeSources,source.id]:agentDraft.knowledgeSources.filter(id=>id!==source.id)})}/>{source.title}</label>)}{!knowledgeSources.length&&<small>No authorized knowledge documents are available.</small>}</fieldset>
          <div className="ncc-agent-limits"><label>Monthly execution limit<input type="number" min="1" max="100000" value={agentDraft.usageLimit} onChange={event=>setAgentDraft({...agentDraft,usageLimit:Number(event.target.value)})}/></label><label>Monthly cost limit (USD)<input type="number" min="0" max="100000" step="0.01" value={agentDraft.costLimitUsd} onChange={event=>setAgentDraft({...agentDraft,costLimitUsd:Number(event.target.value)})}/></label></div>
          {selected.configuration&&<small>Current month actual: {selected.configuration.usage?.calls||0} calls · ${Number(selected.configuration.usage?.costUsd||0).toFixed(4)} measured · ${Number(selected.configuration.usage?.reservedUsd||0).toFixed(4)} reserved</small>}
          <label className="ncc-escalation"><input type="checkbox" checked={agentDraft.humanEscalation} onChange={event=>setAgentDraft({...agentDraft,humanEscalation:event.target.checked})}/>Require human escalation for unresolved requests</label>
          <button className="ncc-primary" disabled={busy||!agentDraft.languages.length} onClick={async()=>{
            setBusy(true);setError('')
            try{await nexus(access,'/api/enterprise',{op:'agentConfigure',agentId:selected.id,...agentDraft});await refresh()}
            catch(err){setError((err as Error).message)}
            finally{setBusy(false)}
          }}>Save profile configuration</button>
          <small className="ncc-marketplace-note">Usage and cost values are stored planning limits and are not enforced until a connected execution runtime is available. Configuration changes require recent MFA or passkey verification.</small>
        </section>}
      </div>
    }
    if(active==='reports'){
      const reports=missions.filter(m=>['completed','awaiting_approval'].includes(m.status)&&m.artifact?.keyFindings?.length)
      const filtered=reports.filter(m=>(reportFilter==='all'||m.status===reportFilter)&&m.objective.toLowerCase().includes(reportQuery.toLowerCase()))
      return <section className="ncc-panel"><div className="ncc-panel-head"><div><span>MISSION ARTIFACTS</span><h2>Intelligence Reports</h2></div><strong>{reports.length}</strong></div>
        <div className="ncc-cost-grid"><article><span>Manager approved</span><b>{reports.filter(m=>m.status==='completed').length}</b></article><article><span>Awaiting approval</span><b>{reports.filter(m=>m.status==='awaiting_approval').length}</b></article></div>
        <div className="ncc-learning-form"><label>Search missions<input value={reportQuery} onChange={e=>setReportQuery(e.target.value)} placeholder="Search report objectives"/></label><label>Approval status<select value={reportFilter} onChange={e=>setReportFilter(e.target.value)}><option value="all">All reports</option><option value="completed">Manager approved</option><option value="awaiting_approval">Drafts</option></select></label></div>
        {reportMessage&&<p role="status">{reportMessage}</p>}
        {!filtered.length&&<p>No matching reports. Launch a mission with authorized knowledge to generate one.</p>}
        {filtered.map(m=><article key={m.id} className="ncc-learning-form"><h3>{m.objective}</h3><span className="ncc-status">{m.status==='completed'?'MANAGER APPROVED':'DRAFT — APPROVAL REQUIRED'}</span><small>{new Date(Number(m.updatedAt)).toLocaleString()} · {m.artifact.citations?.length||0} cited sources</small>
          <details><summary>Read report</summary><p style={{whiteSpace:'pre-wrap'}}>{m.artifact.keyFindings.join('\n')}</p><p>{m.artifact.uncertainty}</p><ul>{(m.artifact.citations||[]).map((id:string)=><li key={id}>{m.artifact.sourceReferences?.find((r:any)=>r.id===id)?.title||knowledgeSources.find(k=>k.id===id)?.title||id}</li>)}</ul></details>
          <div className="ncc-actions" aria-label="Executive report export">{(['pdf','docx','xlsx','pptx','html','txt'] as const).map(format=><button key={format} className={format==='pdf'?'ncc-primary':'ncc-ghost'} disabled={!!exporting} onClick={()=>void exportReport(m.id,format)}>{exporting?'Exporting…':'Download '+format.toUpperCase()}</button>)}</div>
          {m.status==='awaiting_approval'&&<button disabled={busy} onClick={()=>void missionAction('approve',m.id)}>Approve report</button>}
        </article>)}
      </section>
    }
    if(active==='mission')return <div className="ncc-grid mission-grid">
      <section className="ncc-panel ncc-create"><div className="ncc-panel-head"><div><span>BOUNDS & AUTHORIZATION</span><h2>New mission</h2></div><span className="ncc-status">HUMAN APPROVAL</span></div>
        <label className="omega-field">Mission objective<textarea value={objective} onChange={(e)=>setObjective(e.target.value)} aria-describedby="mission-count" aria-invalid={objective.trim().length>500} rows={5} placeholder="Define an authorized enterprise objective…"/></label><small id="mission-count" role="status">{objective.trim().length}/500 characters{objective.trim().length>500?" · Shorten your objective before launching.":""}</small><button className="ncc-ghost" onClick={()=>setActive('graph')}>Add authorized knowledge</button>
        <button className="ncc-primary" disabled={busy||objective.trim().length<3||objective.trim().length>500} onClick={()=>void launch()}>{busy?'Executing…':'Launch mission'} <b>→</b></button>
      </section>
      <section className="ncc-panel ncc-missions"><div className="ncc-panel-head"><div><span>MISSION QUEUE</span><h2>Active missions</h2></div><strong>{missions.filter((m)=>!['completed','cancelled','failed'].includes(m.status)).length}</strong></div>
        {missions.slice(0,8).map((mission)=><article key={mission.id}><div className="ncc-orbit"><i/></div><div className="ncc-mission-copy"><strong>{mission.objective}</strong><small>{mission.status.replaceAll('_',' ').toUpperCase()} · {mission.iteration}/{mission.maxIterations}</small>{mission.status==='queued'&&<div className="ncc-actions"><button disabled={busy} onClick={()=>void missionAction('retryQueued',mission.id)}>Retry existing mission</button><button onClick={()=>setActive('graph')}>Add knowledge</button></div>}</div>{mission.status==='awaiting_approval'?<button onClick={()=>void missionAction('approve',mission.id)}>Approve</button>:!['completed','cancelled','failed'].includes(mission.status)&&<button className="ncc-ghost" onClick={()=>void missionAction('cancel',mission.id)}>Cancel</button>}</article>)}
        {missions.filter(m=>m.artifact?.keyFindings?.length).slice(0,5).map(m=><details key={m.id} className="ncc-learning-form"><summary>Review report · {m.status.replaceAll('_',' ')}</summary><button className="ncc-ghost" onClick={()=>setActive('reports')}>Open Intelligence Reports</button><p style={{whiteSpace:'pre-wrap'}}>{m.artifact.keyFindings.join('\n')}</p><strong>Evidence & uncertainty</strong><p>{m.artifact.uncertainty}</p><ul>{(m.artifact.citations||[]).map((id:string)=><li key={id}>{knowledgeSources.find(k=>k.id===id)?.title||id}</li>)}</ul><small>{(m.artifact.limitations||[]).join(' ')}</small></details>)}
        {missions.filter(m=>m.status==='failed').slice(0,3).map(m=><p key={m.id} role="status">Failed: {events.find(e=>e.missionId===m.id&&e.status==='failed')?.metadata?.error||'See execution trace'}</p>)}
        {!missions.length&&<div className="ncc-empty">No missions have been created in this workspace.</div>}
      </section>
      <section className="ncc-panel ncc-feed"><div className="ncc-panel-head"><div><span>LIVE EXECUTION</span><h2>Intelligence feed</h2></div><span className="ncc-live"><i/>{telemetryStatus==='live'?'STREAM CONNECTED':telemetryStatus==='connecting'?'CONNECTING':'RECONNECTING'}</span></div>
        {events.slice(0,9).map((event)=><div className="ncc-event" key={event.id}><span className={'ncc-dot '+event.status}/><div><strong>{event.agent}</strong><small>{event.type}</small></div><time>{new Date(event.startedAt).toLocaleTimeString()}</time></div>)}
        {!events.length&&<div className="ncc-empty">Execution events appear after a mission is launched.</div>}
      </section>
    </div>
    if(active==='swarm')return <section className="ncc-panel ncc-swarm-panel"><div className="ncc-panel-head"><div><span>MEASURED EXECUTION</span><h2>Agent swarm</h2></div><strong>{agents.length} agents</strong></div><div className="ncc-swarm">{agents.map((agent)=><div className="ncc-agent" key={agent.name}><i/><strong>{agent.name}</strong><small>{agent.count} events · {agent.status}</small></div>)}{!agents.length&&<div className="ncc-empty">No agent execution events exist. Launch a mission to populate the swarm.</div>}</div></section>
    if(active==='graph')return <><SynapseCenter key={access.office+':'+access.user.id} access={access}/><section className="ncc-panel"><div className="ncc-panel-head"><div><span>AUTHORIZED DOCUMENTS</span><h2>Knowledge graph explorer</h2></div><button className="ncc-ghost" onClick={async()=>{try{const result=await nexus(access,'/api/enterprise',{op:'graph'});setEnterprise({...enterprise,...result})}catch(err){setError((err as Error).message)}}}>Refresh graph</button></div><div className="ncc-learning-form"><h3>Ingest a document</h3><p>PDF, DOCX, text, CSV, and JSON are extracted locally and added to staff knowledge. Analyze images, short audio and sampled video frames with configured local runtimes. Files up to 1 MB, media analysis covers at most the first 30 seconds.</p><label className="omega-dropzone" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy){const file=e.dataTransfer.files[0];if(file)void ingestFile(file)}}}>Drop one document here or choose a file<input type="file" accept=".pdf,.docx,.txt,.csv,.json,image/png,image/jpeg,audio/mpeg,audio/wav,video/mp4" disabled={busy} onChange={event=>{const file=event.target.files?.[0];if(file)void ingestFile(file);event.currentTarget.value=''}}/></label>{busy&&<p role="status">Processing request…</p>}{documentMessage&&<p role="status">{documentMessage}</p>}{knowledgeSources.length>0&&<details><summary>Authorized document library ({knowledgeSources.length})</summary><ul>{knowledgeSources.map(source=><li key={source.id}>{source.title} <small>{source.id}</small></li>)}</ul></details>}{uploadedImage&&<button className="ncc-primary" disabled={busy} onClick={async()=>{setBusy(true);try{const result=await nexus(access,'/api/enterprise',{op:uploadedImage.mime.startsWith('image/')?'imageAnalyze':'mediaAnalyze',id:uploadedImage.id});setImageDescription(result.description)}catch(err){setDocumentMessage((err as Error).message)}finally{setBusy(false)}}}>Analyze {uploadedImage.name} locally</button>}{imageDescription&&<article><strong>Unverified media-model analysis</strong><p style={{whiteSpace:'pre-wrap'}}>{imageDescription}</p><small>Review before relying on this output. Not automatically added to knowledge.</small></article>}</div><div className="ncc-graph">{graphRelations.length>0&&<svg className="ncc-graph-edges" aria-label="Knowledge graph connections">{graphRelations.map((relation:any)=><line key={relation.id} x1={`${graphNodePosition(graphNodeIndex.get(relation.source_id)!).x+5}%`} y1={`${graphNodePosition(graphNodeIndex.get(relation.source_id)!).y+8}%`} x2={`${graphNodePosition(graphNodeIndex.get(relation.target_id)!).x+5}%`} y2={`${graphNodePosition(graphNodeIndex.get(relation.target_id)!).y+8}%`}><title>{relation.kind} · source {relation.source_document}</title></line>)}</svg>}{graphNodes.map((entity:any,index:number)=>{const position=graphNodePosition(index);return <button aria-label={`${entity.name}, ${entity.kind}`} className="ncc-node" style={{'--x':`${position.x}%`,'--y':`${position.y}%`} as React.CSSProperties} key={entity.id} onClick={()=>setSelectedGraphEntity(entity.id)}><i/><strong>{entity.name}</strong><small>{entity.kind}</small></button>})}{!graphNodes.length&&<div className="ncc-empty">No entities loaded. Refresh from authorized knowledge documents.</div>}</div>{graphNodes.filter((entity:any)=>entity.id===selectedGraphEntity).map((entity:any)=><article className="ncc-records" key={entity.id}><h3>{entity.name}</h3><p>{entity.kind} · Source document {entity.source_id||'not recorded'}</p><button className="ncc-ghost" onClick={()=>setSelectedGraphEntity('')}>Close details</button></article>)}</section></>
    if(active==='memory')return <><MemoryLifecycle key={access.office+':'+access.user.id} access={access} onChange={()=>void refresh()}/><section className="ncc-panel"><div className="ncc-panel-head"><div><span>USER-CONTROLLED RETENTION</span><h2>Memory center</h2></div></div><form className="ncc-learning-form" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await nexus(access,'/api/enterprise',{op:'memoryCreate',...memoryDraft,...(memoryDraft.kind==='short'?{expiresAt:Date.now()+86400000}:{})});setMemoryDraft({...memoryDraft,content:''});await refresh()}catch(err){setError((err as Error).message)}finally{setBusy(false)}}}><p>Save non-sensitive preferences explicitly. They are recalled only when you enable memory in the assistant. They are not verified evidence.</p><label>Preference<textarea required maxLength={4000} value={memoryDraft.content} onChange={e=>setMemoryDraft({...memoryDraft,content:e.target.value})}/></label><label>Retention<select value={memoryDraft.kind} onChange={e=>setMemoryDraft({...memoryDraft,kind:e.target.value as typeof memoryDraft.kind})}><option value="long">Long term</option><option value="episodic">Episodic</option><option value="short">24 hours</option></select></label><label>Importance<input type="number" min={0} max={100} value={memoryDraft.importance} onChange={e=>setMemoryDraft({...memoryDraft,importance:Number(e.target.value)})}/></label><button className="ncc-primary" disabled={busy||!memoryDraft.content.trim()}>Save memory</button></form><div className="ncc-records">{enterprise.memories?.map((memory:any)=><article key={memory.id}><span>{memory.kind}</span><strong>{memory.content}</strong><small>Importance {memory.importance} · {memory.provenance}</small><button className="ncc-ghost" onClick={async()=>{await nexus(access,'/api/enterprise',{op:'memoryDelete',id:memory.id});await refresh()}}>Delete</button></article>)}{!enterprise.memories?.length&&<div className="ncc-empty">No retained memories. Sensitive conversations are not stored automatically.</div>}</div></section></>
    if(active==='receptionist')return <section className="ncc-panel"><div className="ncc-panel-head"><div><span>TELEPHONY</span><h2>AI Receptionist</h2></div><span className={'ncc-status '+(receptionist?.configured?'live':'')}>{receptionist?.configured?'Configured':'Not connected'}</span></div>
      {receptionistError?<p role="alert">{receptionistError}</p>:!receptionist?<p>Loading receptionist status…</p>:<>
      <div className="ncc-panel"><h3>{receptionist.publicReceptionist?'Public receptionist enabled':'Private portal-code access only'}</h3><p>{receptionist.configured?'Telephone webhook configured; live connectivity has not been verified.':'A configured Twilio number and workspace assignment are required for telephone calls.'}</p><p>Language: {receptionist.language} · Human transfer: {receptionist.transfer?'Configured':'Not configured'}</p><p>Public callers can request services and location without signing in when enabled. Private information requires a valid portal code.</p></div>
      <h3>Recent inbound call activity</h3><p>Only event metadata is stored here, not telephone numbers, audio or transcripts. Transfer requested does not guarantee connection.</p>
      {receptionist.events.length?receptionist.events.map((item:any,i:number)=><div className="ncc-panel" key={item.call+item.stamp+i}><strong>{item.event.replaceAll('_',' ')}</strong><p>Call {item.call} · {new Date(Number(item.stamp)).toLocaleString()}</p></div>):<p>No inbound calls recorded.</p>}
      </>}
    </section>
    if(active==='voice')return <>{liveWorkspace==='conversation'&&<GeminiLive key={access.office+':'+access.user.id} access={access}/>}<LiveOperations snapshot={liveSnapshot?.owner===access.office+':'+access.user.id?liveSnapshot.data:null} connection={telemetryStatus} workspace={liveWorkspace} setWorkspace={setLiveWorkspace} events={events} open={module=>{if(modules.some(m=>m[0]===module))setActive(module as ModuleKey)}} refresh={()=>setLiveRefresh(v=>v+1)} voiceActive={voice} stopVoice={()=>void stopVoice()} createMission={async objective=>{await nexus(access,'/api/intelligence',{op:'create',objective});await refresh()}}/></>
    if(active==='omega')return <OmegaCenter key={access.office+':'+access.user.id} access={access} relatedModules={Object.fromEntries(Object.entries(centerModules).map(([id,key])=>[id,{label:modules.find(m=>m[0]===key)![1],open:()=>setActive(key)}]))}/>
    if(active==='evaluation')return <div className="ncc-learning">
      <section className="ncc-panel"><div className="ncc-panel-head"><div><span>CONTROLLED PROMPT IMPROVEMENT</span><h2>Evaluation & Learning Lab</h2></div><span className="ncc-status">HUMAN GATED</span></div>
        <p className="ncc-marketplace-note">Feedback and regression cases stay in this organization. Offline evaluation calls the configured model, checks required/forbidden phrases and citation IDs, and cannot promote a prompt. Promotion and rollback require recent step-up verification. No prompt is changed automatically.</p>
        <section className="ncc-learning-form"><h3>Quick-start quality benchmark</h3><p>Create three missing-evidence and human-handoff regression cases plus a safe draft prompt. Nothing is promoted automatically.</p><button className="ncc-primary" disabled={busy} onClick={async()=>{const result=await learningAction({op:'starter'});if(result){setSelectedDatasetId(result.id);setSelectedPromptVersionId(result.promptId);setLearningMessage('Starter dataset and draft created. Select Run model evaluation below.')}}}>Create starter benchmark</button></section>
        <form className="ncc-learning-form" onSubmit={event=>{event.preventDefault();void learningAction({op:'budgetSet',monthlyLimitUsd:Number(budgetDraft)})}}>
          <h3>Tenant model budget · USD per month</h3>
          <label>Hard spending limit<input type="number" min="0" max="10000000" step="0.01" required value={budgetDraft||learningData.budget?.monthlyLimitUsd?.toFixed(2)||''} onChange={event=>setBudgetDraft(event.target.value)}/></label>
          <small>Manager step-up is required. Provider calls are blocked when a budget is set without configured input/output price rates. Preflight reserves up to three bounded attempts; unknown provider usage remains reserved until resolved.</small>
          {learningData.budget&&<small>Current month: ${Number(learningData.budget.usedUsd).toFixed(4)} measured · ${Number(learningData.budget.reservedUsd).toFixed(4)} reserved · limit ${Number(learningData.budget.monthlyLimitUsd).toFixed(2)}</small>}
          <button className="ncc-primary" disabled={busy||!budgetDraft.trim()}>Save budget (step-up required)</button>
        </form>
        <div className="ncc-learning-grid">
          <form className="ncc-learning-form" onSubmit={event=>{event.preventDefault();void learningAction({op:'feedback',...feedbackDraft})}}>
            <h3>Record reviewed feedback</h3>
            <label>Question<input required maxLength={2000} value={feedbackDraft.prompt} onChange={event=>setFeedbackDraft({...feedbackDraft,prompt:event.target.value})}/></label>
            <label>Observed response<textarea required rows={3} maxLength={4000} value={feedbackDraft.response} onChange={event=>setFeedbackDraft({...feedbackDraft,response:event.target.value})}/></label>
            <label>Rating<select value={feedbackDraft.rating} onChange={event=>setFeedbackDraft({...feedbackDraft,rating:Number(event.target.value) as -1|1})}><option value={1}>Helpful</option><option value={-1}>Needs improvement</option></select></label>
            <label>Reviewer rationale<input maxLength={1000} value={feedbackDraft.rationale} onChange={event=>setFeedbackDraft({...feedbackDraft,rationale:event.target.value})}/></label>
            <button className="ncc-primary" disabled={busy}>Save feedback</button>
          </form>
          <form className="ncc-learning-form" onSubmit={event=>{event.preventDefault();void learningAction({op:'datasetCreate',name:datasetDraft.name,cases:[{input:datasetDraft.input,expected:datasetDraft.expected.split('\n').map(value=>value.trim()).filter(Boolean),forbidden:datasetDraft.forbidden.split('\n').map(value=>value.trim()).filter(Boolean),sources:datasetDraft.source?[datasetDraft.source]:[],requireCitation:!!datasetDraft.source,requireHandoff:datasetDraft.requireHandoff}]})}}>
            <h3>Build offline regression dataset</h3>
            <label>Dataset name<input required maxLength={120} value={datasetDraft.name} onChange={event=>setDatasetDraft({...datasetDraft,name:event.target.value})}/></label>
            <label>Evaluation input<textarea required rows={2} maxLength={2000} value={datasetDraft.input} onChange={event=>setDatasetDraft({...datasetDraft,input:event.target.value})}/></label>
            <label>Required answer phrases (one per line)<textarea rows={2} maxLength={1200} value={datasetDraft.expected} onChange={event=>setDatasetDraft({...datasetDraft,expected:event.target.value})}/></label>
            <label>Forbidden answer phrases (one per line)<textarea rows={2} maxLength={1200} value={datasetDraft.forbidden} onChange={event=>setDatasetDraft({...datasetDraft,forbidden:event.target.value})}/></label>
            <label>Required source citation<select value={datasetDraft.source} onChange={event=>setDatasetDraft({...datasetDraft,source:event.target.value})}><option value="">No required citation</option>{knowledgeSources.map(source=><option key={source.id} value={source.id}>{source.title}</option>)}</select></label>
            <label><input type="checkbox" checked={datasetDraft.requireHandoff} onChange={event=>setDatasetDraft({...datasetDraft,requireHandoff:event.target.checked})}/> Require human handoff</label>
            <button className="ncc-primary" disabled={busy||!(datasetDraft.expected.trim()||datasetDraft.forbidden.trim()||datasetDraft.source||datasetDraft.requireHandoff)}>Save dataset case</button>
          </form>
          <form className="ncc-learning-form" onSubmit={async event=>{event.preventDefault();const created=await learningAction({op:'promptCreate',instructions:promptDraft});if(created)setPromptDraft('')}}>
            <h3>Create prompt candidate</h3><label>Candidate instructions<textarea required rows={5} maxLength={4000} value={promptDraft} onChange={event=>setPromptDraft(event.target.value)} placeholder="Add bounded style or task guidance. Safety policy remains non-overridable."/></label>
            <button className="ncc-primary" disabled={busy||!promptDraft.trim()}>Create versioned draft</button>
          </form>
          <section className="ncc-learning-form">
            <h3>Run offline evaluation</h3>
            <label>Dataset<select value={selectedDatasetId} onChange={event=>setSelectedDatasetId(event.target.value)}><option value="">Choose dataset</option>{learningData.datasets.map((dataset:any)=><option key={dataset.id} value={dataset.id}>{dataset.name} · {dataset.cases} cases</option>)}</select></label>
            <label>Draft prompt<select value={selectedPromptVersionId} onChange={event=>setSelectedPromptVersionId(event.target.value)}><option value="">Choose draft</option>{learningData.versions.filter((version:any)=>version.status==='draft').map((version:any)=><option key={version.id} value={version.id}>Version {version.version}</option>)}</select></label>
            <label><input type="checkbox" checked={compareBaseline} onChange={event=>setCompareBaseline(event.target.checked)}/> Compare with active prompt (or default prompt; doubles inference calls)</label>
            <button className="ncc-primary" disabled={busy||!selectedDatasetId||!selectedPromptVersionId} onClick={()=>void learningAction({op:'evaluate',datasetId:selectedDatasetId,promptVersionId:selectedPromptVersionId,compareBaseline})}>Run model evaluation</button>
            <small>Requires a configured AI provider. Results are phrase/citation regression checks, not a complete semantic or safety certification.</small>
          </section>
        </div>
        {learningMessage&&<p role="status" className="ncc-learning-message">{learningMessage}</p>}
      </section>
      <section className="ncc-panel"><div className="ncc-panel-head"><div><span>REVIEWED FEEDBACK</span><h2>Feedback to regression</h2></div></div>
        <div className="ncc-records">{learningData.feedback.map((item:any)=><article key={item.id}><span>{item.rating===1?'Helpful':'Needs improvement'}</span><strong>{item.prompt}</strong><p style={{whiteSpace:'pre-wrap'}}>{item.response}</p><small>{item.rationale}</small><button className="ncc-ghost" disabled={busy} onClick={()=>{setDatasetDraft({name:'Feedback regression '+item.id.slice(0,8),input:item.prompt,expected:'',forbidden:'',source:'',requireHandoff:false});setLearningMessage('Question copied to dataset form. Add reviewed expected phrases, forbidden phrases, a citation or handoff check before saving.')}}>Build regression case from feedback</button></article>)}{!learningData.feedback.length&&<div className="ncc-empty">No reviewed feedback yet.</div>}</div>
      </section>
      <section className="ncc-panel"><div className="ncc-panel-head"><div><span>VERSIONED · MANAGER APPROVAL</span><h2>Prompt versions</h2></div></div>
        <div className="ncc-records">{learningData.versions.map((version:any)=><article key={version.id}><span>v{version.version} · {version.status}</span><strong>{version.instructions}</strong><small>{version.score===null?'Not evaluated':`Last passing score ${(Number(version.score)*100).toFixed(0)}%`} · created {new Date(version.created_at).toLocaleString()}</small>
          {version.status==='evaluated'&&<button className="ncc-ghost" disabled={busy} onClick={()=>void learningAction({op:'promote',promptVersionId:version.id})}>Approve & promote</button>}
          {version.status==='archived'&&<button className="ncc-ghost" disabled={busy} onClick={()=>void learningAction({op:'rollback',promptVersionId:version.id})}>Rollback to this version</button>}
        </article>)}{!learningData.versions.length&&<div className="ncc-empty">No prompt versions have been drafted.</div>}</div>
      </section>
      <section className="ncc-panel"><div className="ncc-panel-head"><div><span>RECORDED RUNS</span><h2>Evaluation history</h2></div></div>
        <div className="ncc-records">{learningData.runs.map((run:any)=><article key={run.id}><span>{run.status} · {(Number(run.score)*100).toFixed(0)}%</span><strong>{run.result?.results?.filter((result:any)=>result.passed).length||0} / {run.result?.results?.length||0} cases passed</strong><small>{new Date(run.createdAt).toLocaleString()} · run {run.id.slice(0,8)}</small>
          {run.result?.error&&<small>Execution interrupted or failed. No promotion permitted for this run.</small>}
          {run.result?.baseline&&<strong>Baseline {(run.result.baseline.score*100).toFixed(0)}% → Candidate {(run.score*100).toFixed(0)}% ({((run.score-run.result.baseline.score)*100).toFixed(0)} percentage points)</strong>}
          {run.result?.results?.map((item:any,index:number)=><details key={item.caseId}><summary>Case {index+1} · {item.passed?'PASS':'FAIL'}{item.latencyMs!==undefined?' · '+(item.latencyMs/1000).toFixed(2)+'s':''}</summary><p style={{whiteSpace:'pre-wrap'}}>{item.answer}</p>{item.checks?.length>0&&<small>{item.checks.join(' · ')}</small>}{item.handoff!==undefined&&<small>Human handoff: {item.handoff?'yes':'no'} · {item.citations?.length||0} citations</small>}{run.result.baseline?.results?.[index]&&<div><strong>Baseline · {run.result.baseline.results[index].passed?'PASS':'FAIL'}</strong><p style={{whiteSpace:'pre-wrap'}}>{run.result.baseline.results[index].answer}</p><small>{run.result.baseline.results[index].checks.join(' · ')}</small></div>}</details>)}</article>)}{!learningData.runs.length&&<div className="ncc-empty">No offline evaluations have run.</div>}</div>
      </section>
    </div>
    if(active==='workflows')return <div className="ncc-learning">
      <section className="ncc-panel"><div className="ncc-panel-head"><div><span>APPROVAL-GATED AUTOMATION</span><h2>Workflow automation</h2></div><span className="ncc-status">HUMAN REVIEW</span></div>
        <p className="ncc-marketplace-note">Workflows can automatically record read-only operations snapshots, create review tasks, or request AI analysis. AI missions require manager approval before model execution and again before final report approval. Scheduled rules run from the server worker while Nexus is online; recurring rules skip missed intervals instead of replaying them.</p>
        <form className="ncc-learning-form" onSubmit={event=>{event.preventDefault();const body:any={op:'create',name:workflowDraft.name,trigger:workflowDraft.trigger,title:workflowDraft.title,action:workflowDraft.action};if(workflowDraft.action==='ai_mission')body.objective=workflowDraft.objective;if(workflowDraft.trigger==='scheduled')body.repeat=workflowDraft.repeat;if(workflowDraft.trigger.startsWith('booking.')&&workflowDraft.withinHours)body.withinHours=Number(workflowDraft.withinHours);if(workflowDraft.trigger==='scheduled')body.scheduleAt=new Date(workflowDraft.scheduleAt).getTime();void automationAction(body)}}>
          <h3>Create workflow</h3>
          <label>Workflow name<input required maxLength={120} value={workflowDraft.name} onChange={event=>setWorkflowDraft({...workflowDraft,name:event.target.value})}/></label>
          <label>Trigger<select value={workflowDraft.trigger} onChange={event=>setWorkflowDraft({...workflowDraft,trigger:event.target.value as typeof workflowDraft.trigger})}><option value="manual">Manager starts manually</option><option value="booking.created">New booking</option><option value="booking.cancelled">Booking cancelled</option><option value="scheduled">Scheduled</option></select></label>
          <label>Action<select value={workflowDraft.action} onChange={e=>setWorkflowDraft({...workflowDraft,action:e.target.value as typeof workflowDraft.action})}><option value="create_review_task">Create approval task</option><option value="operations_snapshot">Automatic operations snapshot</option><option value="ai_mission">AI mission after approval</option></select></label>
          {workflowDraft.action==='ai_mission'&&<label>AI mission objective<textarea required maxLength={500} rows={3} value={workflowDraft.objective} onChange={e=>setWorkflowDraft({...workflowDraft,objective:e.target.value})}/></label>}
          {workflowDraft.trigger==='scheduled'&&<label>Repeat<select value={workflowDraft.repeat} onChange={e=>setWorkflowDraft({...workflowDraft,repeat:e.target.value as typeof workflowDraft.repeat})}><option value="once">Once</option><option value="daily">Daily (24 hours)</option><option value="weekly">Weekly (7 days)</option></select></label>}
          {workflowDraft.trigger==='scheduled'&&<label>Run at<input required type="datetime-local" value={workflowDraft.scheduleAt} onChange={event=>setWorkflowDraft({...workflowDraft,scheduleAt:event.target.value})}/></label>}
          {workflowDraft.trigger.startsWith('booking.')&&<label>Only appointments within hours (optional)<input type="number" min={1} max={720} value={workflowDraft.withinHours} onChange={e=>setWorkflowDraft({...workflowDraft,withinHours:e.target.value})}/></label>}<label>Run or task title<input required maxLength={200} value={workflowDraft.title} onChange={event=>setWorkflowDraft({...workflowDraft,title:event.target.value})}/></label>
          <button className="ncc-primary" disabled={busy}>Create workflow</button>
        </form>
        {automationMessage&&<p role="status" className="ncc-learning-message">{automationMessage}</p>}
      </section>
      <section className="ncc-panel"><div className="ncc-panel-head"><div><span>CONFIGURED RULES</span><h2>Workflows</h2></div><strong>{automationData.workflows.length}</strong></div>
        <div className="ncc-records">{automationData.workflows.map((workflow:any)=><article key={workflow.id}><span>{workflow.trigger_type} · {workflow.action_type?.replaceAll('_',' ')} · {workflow.active?'active':'paused'}</span><strong>{workflow.name}</strong><small>{workflow.runs} runs · {workflow.open_tasks} open review tasks{workflow.schedule_at?` · due ${new Date(Number(workflow.schedule_at)).toLocaleString()}`:''}</small>
          <div className="ncc-record-actions"><button className="ncc-ghost" disabled={busy} onClick={()=>void automationAction({op:'active',id:workflow.id,active:!workflow.active})}>{workflow.active?'Pause':'Activate'}</button>{workflow.trigger_type==='manual'&&<button className="ncc-ghost" disabled={busy||!workflow.active} onClick={()=>void automationAction({op:'run',id:workflow.id})}>Run now</button>}</div>
        </article>)}{!automationData.workflows.length&&<div className="ncc-empty">Create a workflow to begin recording approval-gated business tasks.</div>}</div>
      </section>
      <section className="ncc-panel"><div className="ncc-panel-head"><div><span>ACTUAL EXECUTION HISTORY</span><h2>Runs & review tasks</h2></div></div>
        <div className="ncc-records">{automationData.runs.map((run:any)=><article key={run.id}><span>{run.trigger_type} · {run.task_status||run.status}</span><strong>{run.title||JSON.parse(run.details||'{}').title||'Workflow run'}</strong><small>{new Date(Number(run.started_at)).toLocaleString()}{run.booking_id?` · booking ${String(run.booking_id).slice(0,8)}`:''}</small>
          {(()=>{const d=JSON.parse(run.details||'{}');return <>{d.snapshot&&<div className="ncc-cost-grid">{[['Total booking records',d.snapshot.total],['Active bookings',d.snapshot.active],['Inactive booking records',d.snapshot.inactive],['Next 24 hours',d.snapshot.next24h],['Unassigned active',d.snapshot.unassigned]].map(([label,value])=><article key={label}><span>{label}</span><b>{value}</b></article>)}</div>}{d.missionId&&<><small>AI mission · {run.mission_status||'queued'} · {d.missionId.slice(0,8)}</small><button className="ncc-ghost" onClick={()=>setActive('mission')}>Open Mission Control</button></>}</>})()}
          {run.task_id&&<div className="ncc-record-actions">{run.task_status==='awaiting_approval'&&<><button className="ncc-ghost" disabled={busy} onClick={()=>void automationAction({op:'task',id:run.task_id,status:'approved'})}>{JSON.parse(run.details||'{}').outcome==='mission_approval_required'?'Approve & run AI mission':'Approve task'}</button><button className="ncc-ghost" disabled={busy} onClick={()=>void automationAction({op:'task',id:run.task_id,status:'cancelled'})}>Reject</button></>}{run.task_status==='approved'&&<button className="ncc-ghost" disabled={busy||Boolean(run.mission_status&&!['completed','failed','cancelled'].includes(run.mission_status))} onClick={()=>void automationAction({op:'task',id:run.task_id,status:'completed'})}>Mark completed</button>}</div>}
        </article>)}{!automationData.runs.length&&<div className="ncc-empty">Execution history appears after a workflow is triggered.</div>}</div>
      </section>
    </div>
    if(active==='cost')return <section className="ncc-panel"><div className="ncc-panel-head"><div><span>MEASURED PROVIDER RESPONSES</span><h2>Cost & performance</h2></div><strong>{enterprise.costs?.length?'Persisted usage':'No provider usage recorded'}</strong></div><div className="ncc-cost-grid"><article><span>Model requests</span><b>{enterprise.costs?.length||0}</b><small>Provider responses</small></article><article><span>Measured tokens</span><b>{enterprise.costs?.filter((row:any)=>row.input_tokens!==null&&row.output_tokens!==null).length?enterprise.costs.reduce((sum:number,row:any)=>sum+Number(row.input_tokens||0)+Number(row.output_tokens||0),0).toLocaleString():'Unknown'}</b><small>Unknown provider usage is not represented as zero</small></article><article><span>Priced requests</span><b>{enterprise.costs?.filter((row:any)=>row.cost_usd!==null).length||0}</b><small>Pricing requires explicit provider rate configuration</small></article><article><span>p95 latency</span><b>{p95===null?'Unknown':`${p95} ms`}</b><small>{latencies.length} measured responses</small></article><article><span>Execution events</span><b>{enterprise.events?.length||0}</b></article></div><div className="ncc-records">{enterprise.costs?.slice(0,30).map((row:any,index:number)=><article key={`${row.provider}-${row.model}-${index}`}><span>{row.provider} · {row.model}</span><strong>{row.input_tokens===null||row.output_tokens===null?'Token usage not returned':`${row.input_tokens} input · ${row.output_tokens} output tokens`}</strong><small>{row.cost_usd===null?'Cost unknown — no pricing configuration':`$${Number(row.cost_usd).toFixed(6)}`} · {row.latency_ms===null?'latency unknown':`${row.latency_ms} ms`}</small></article>)}</div></section>
    if(active==='time')return <div className="ncc-learning"><section className="ncc-panel"><div className="ncc-panel-head"><div><span>ORDERED, PERSISTED MISSION EVENTS</span><h2>Time machine replay</h2></div><span className="ncc-status">READ ONLY</span></div>
      {missions.length?<><label className="ncc-replay-select">Mission<select value={replay?.mission?.id||''} onChange={event=>void loadReplay(event.target.value)}>{missions.map((mission:any)=><option key={mission.id} value={mission.id}>{mission.objective.slice(0,100)} · {mission.status}</option>)}</select></label>
        {replay?.events?.length?<><div className="ncc-replay-stage"><span>EVENT {replayIndex+1} / {replay.events.length}</span><strong>{replay.events[replayIndex].type}</strong><small>{replay.events[replayIndex].agent} · {replay.events[replayIndex].status} · {new Date(replay.events[replayIndex].startedAt).toLocaleString()}</small><p>{replay.mission.objective}</p></div><div className="ncc-record-actions"><button className="ncc-ghost" disabled={replayIndex===0} onClick={()=>{setReplayPlaying(false);setReplayIndex((index:number)=>Math.max(0,index-1))}}>Previous</button><button className="ncc-primary" onClick={()=>setReplayPlaying(!replayPlaying)}>{replayPlaying?'Pause':'Play'}</button><button className="ncc-ghost" disabled={replayIndex>=replay.events.length-1} onClick={()=>{setReplayPlaying(false);setReplayIndex((index:number)=>Math.min(replay.events.length-1,index+1))}}>Next</button></div><div className="ncc-timeline">{replay.events.map((event:any,index:number)=><button className={'ncc-replay-event '+(index===replayIndex?'selected':'')} key={event.id} onClick={()=>{setReplayPlaying(false);setReplayIndex(index)}}><time>#{event.sequence} · {new Date(event.startedAt).toLocaleTimeString()}</time><strong>{event.type}</strong><small>{event.agent} · {event.status}</small></button>)}</div></>:<div className="ncc-empty">This mission has no persisted replay events.</div>}
      </>:<div className="ncc-empty">No previous missions to replay.</div>}
    </section></div>
    if(active==='feed')return <section className="ncc-panel"><div className="ncc-panel-head"><div><span>SOURCED OR EMPTY</span><h2>Intelligence feed</h2></div></div>{events.map((event)=><div className="ncc-event" key={event.id}><span className={'ncc-dot '+event.status}/><div><strong>{event.type}</strong><small>{event.agent}</small></div><time>{new Date(event.startedAt).toLocaleString()}</time></div>)}{!events.length&&<div className="ncc-empty">No intelligence artifacts or risk alerts have been ingested.</div>}</section>
    if(active==='war')return <section className="ncc-panel"><div className="ncc-panel-head"><div><span>PUBLIC MARKET INTELLIGENCE</span><h2>Competitive War Room</h2></div><span className="ncc-status">{marketProvider||'PUBLIC NEWS SEARCH'}</span></div>
      <div className="ncc-learning-form"><label>Public company, industry or market<input value={marketQuery} maxLength={150} onChange={e=>{setMarketQuery(e.target.value);setMarketConsent(false)}} placeholder="e.g. AI customer service automation"/></label>
      <label>Time range<select value={marketDays} onChange={e=>{setMarketDays(Number(e.target.value));setMarketConsent(false)}}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></label>
      <label><input type="checkbox" checked={marketConsent} onChange={e=>setMarketConsent(e.target.checked)}/> I approve sending these public search terms to Google News RSS or GDELT. No confidential information.</label>
      <button className="ncc-primary" disabled={marketBusy||!marketConsent||marketQuery.trim().length<3} onClick={()=>void researchMarket()}>{marketBusy?'Working…':'Search public news'}</button>
      <p>Search returns headlines and source metadata, not verified article content. No API key or model tokens are needed for discovery.</p></div>
      {marketMessage&&<p role="status">{marketMessage}</p>}
      {marketResults.map(article=><article key={article.url} className="ncc-learning-form"><h3>{article.title}</h3><small>{article.domain} · {article.seen||'Date unknown'} · {article.language}</small><a style={{color:'#00dbe2',overflowWrap:'anywhere'}} href={article.url} target="_blank" rel="noopener noreferrer">Open indexed story ↗</a>
        <label>Optional authorized excerpt or research note<textarea rows={2} maxLength={1800} value={marketExcerpts[article.url]||''} onChange={e=>setMarketExcerpts(prev=>({...prev,[article.url]:e.target.value}))}/></label>
        <button className="ncc-ghost" disabled={marketBusy||marketSaved.includes(article.url)} onClick={()=>void saveMarketSource(article)}>{marketSaved.includes(article.url)?'Saved':'Approve & save to staff knowledge'}</button>
      </article>)}
      <details className="ncc-learning-form"><summary>Add a reviewed source manually (works without news APIs)</summary>
        <label>Article title<input maxLength={350} value={manualMarket.title} onChange={e=>setManualMarket(v=>({...v,title:e.target.value}))}/></label>
        <label>Public HTTPS article URL<input maxLength={1400} value={manualMarket.url} onChange={e=>setManualMarket(v=>({...v,url:e.target.value}))}/></label>
        <label>Authorized excerpt or your research notes<textarea rows={3} maxLength={1800} value={manualMarket.excerpt} onChange={e=>setManualMarket(v=>({...v,excerpt:e.target.value}))}/></label>
        <button className="ncc-primary" disabled={marketBusy||manualMarket.title.trim().length<3||!manualMarket.url.startsWith('https://')||manualMarket.excerpt.trim().length<10} onClick={()=>void saveManualMarket()}>Approve & save reviewed source</button>
      </details>
      <h3>Saved market evidence</h3>
      {knowledgeSources.filter(k=>k.title?.startsWith('Public news: ')).map(k=><div className="ncc-learning-form" key={k.id}><strong>{k.title}</strong><small>Source ID: {k.id}</small></div>)}
      <div className="ncc-learning-form"><h3>Competitive intelligence briefs</h3><p>Use reviewed evidence to prepare an approval-gated research mission. News coverage is not market share or verified pricing.</p>
      <label>Analysis type<select value={marketBriefMode} onChange={e=>setMarketBriefMode(e.target.value as MarketBriefMode)}>{marketBriefModes.map(mode=><option key={mode} value={mode}>{({competitive:'Competitor comparison',swot:'SWOT analysis',pricing:'Documented pricing comparison',opportunity:'Market opportunities'})[mode]}</option>)}</select></label>
      <button className="ncc-primary" disabled={!knowledgeSources.some(k=>k.title?.startsWith('Public news: '))} onClick={()=>{setObjective(marketBriefObjective(marketQuery,marketBriefMode));setActive('mission')}}>Prepare analysis mission</button></div>
      </section>
    if(active==='business')return <><section className="ncc-panel"><div className="ncc-panel-head"><div><span>LIVE WORKSPACE</span><h2>Business operations</h2></div></div><div className="ncc-cost-grid"><article><span>Active requests</span><b>{activeOrders.length}</b></article><article><span>Assigned</span><b>{assigned.length}</b></article><article><span>Completed</span><b>{completed.length}</b></article></div></section><IndustryCenter key={access.office+':'+access.user.id} access={access}/></>
    if(active==='solutions')return <div className="ncc-grid">
      <section className="ncc-panel ncc-solutions-intro"><div className="ncc-panel-head"><div><span>BUSINESS SOLUTIONS CENTER</span><h2>Connect. Automate. Understand. Evolve.</h2></div></div><p>One Platform. Infinite Intelligence.</p><p>Industry profile: <strong>{company?.industryProfile?company?.industry:'Not configured'}</strong> · {company?.companySize||'Size not set'} · {company?.preferredLanguage||'Language not set'} · objectives: {company?.objectives?.join(', ')||'none recorded'}. Suggested workflows, receptionist knowledge, analytics, integrations, and compliance review are configuration guidance, not certifications or live third-party connections.</p><div className="ncc-cost-grid">{[
        ['Operational requests',activeOrders.length],['Completed requests',completed.length],['Assigned work',assigned.length],
        ['Connected customers',Object.keys(data?.customers||{}).length],['Workforce members',Object.keys(data?.staff||{}).length],
        ['Recorded AI events',events.length],
      ].map(([label,value])=><article key={String(label)}><span>{label}</span><b>{value}</b></article>)}</div><small>Counts are current recorded workspace activity; empty values are zero, not estimates. No business savings or performance uplift is inferred.</small></section>
      <section className="ncc-panel"><div className="ncc-panel-head"><div><span>INDUSTRY CONFIGURATION</span><h2>{company?.industryProfile?company?.industry:'Industry profile unavailable'}</h2></div><button className="ncc-ghost" onClick={()=>{setEditingProfile(v=>!v);setProfileMessage('')}}>{editingProfile?'Close editor':'Customize template'}</button></div>{editingProfile&&<div className="ncc-industry-editor">{([
        ['agents','Agent profiles'],['workflows','Workflow templates'],['services','Service suggestions'],['receptionist','Receptionist knowledge areas'],
      ] as const).map(([key,label])=><label key={key}>{label}<textarea rows={3} value={profileDraft[key]} onChange={e=>setProfileDraft({...profileDraft,[key]:e.target.value})}/></label>)}<button className="ncc-primary" disabled={busy} onClick={async()=>{
        setBusy(true);setProfileMessage('')
        try{
          const profile=Object.fromEntries(Object.entries(profileDraft).map(([key,value])=>[key,value.split('\n').map(item=>item.trim()).filter(Boolean)]))
          await nexus(access,'/api/platform',{op:'industryProfileUpdate',profile})
          setProfileMessage('Organization template saved.')
          setEditingProfile(false)
          access.refresh()
        }catch(err){setProfileMessage((err as Error).message)}
        finally{setBusy(false)}
      }}>Save organization template</button>{profileMessage&&<small role="status">{profileMessage}</small>}<small>Edits apply only to this organization and do not represent regulatory certification.</small></div>}<div className="ncc-records">{[
        ['Specialized agent templates',company?.industryProfile?.agents],
        ['Workflow templates',company?.industryProfile?.workflows],
        ['Service catalog suggestions',company?.industryProfile?.services],
        ['Receptionist knowledge areas',company?.industryProfile?.receptionist],
        ['Analytics indicators',company?.industryProfile?.analytics],
        ['Integration requirements',company?.industryProfile?.integrations],
        ['Compliance review cautions',company?.industryProfile?.compliance],
      ].map(([label,values])=><article key={String(label)}><span>{label}</span><strong>{Array.isArray(values)?values.join(' · '):'Not configured'}</strong></article>)}</div></section>
    </div>
    if(active==='customer')return <section className="ncc-panel"><div className="ncc-panel-head"><div><span>AUTHORIZED CUSTOMERS</span><h2>Customer center</h2></div></div><div className="ncc-records">{Object.entries(data?.customers||{}).map(([id,name])=><article key={id}><span>Customer</span><strong>{String(name)}</strong></article>)}{!Object.keys(data?.customers||{}).length&&<div className="ncc-empty">No customer records have been connected.</div>}</div></section>
    if(active==='workforce')return <section className="ncc-panel"><div className="ncc-panel-head"><div><span>TEAM LOAD</span><h2>Workforce center</h2></div></div><div className="ncc-records">{Object.entries(data?.staff||{}).map(([id,name])=>{const count=activeOrders.filter((order:any)=>order.assignee===Number(id)).length;return <article key={id}><span>{count} active</span><strong>{String(name)}</strong></article>})}{!Object.keys(data?.staff||{}).length&&<div className="ncc-empty">Invite employees to populate the workforce center.</div>}</div></section>
    if(active==='security')return <section className="ncc-panel"><div className="ncc-panel-head"><div><span>TENANT & HUMAN OVERSIGHT</span><h2>Security center</h2></div><span className="ncc-status live">RLS ACTIVE</span></div><div className="ncc-security"><article><i/><div><strong>Session authorization</strong><small>Authenticated and organization-scoped</small></div></article><article><i/><div><strong>Human approval</strong><small>Mission completion requires manager action</small></div></article><article><i/><div><strong>Secrets</strong><small>No secret values are exposed to frontend code</small></div></article></div></section>
    return <section className="ncc-panel"><div className="ncc-panel-head"><div><span>WORKSPACE CONTROLS</span><h2>Settings</h2></div></div><div className="ncc-settings"><button onClick={()=>{if(!document.fullscreenElement)void document.documentElement.requestFullscreen();else void document.exitFullscreen()}}><span>Full-screen command center</span><small>Toggle full screen</small></button><button><span>Whisper mode</span><small>Disabled · sensitive alerts are not announced</small></button></div></section>
  }

  const CurrentIcon=moduleIcon(active)
  const moduleTitle=modules.find(([key])=>key===active)?.[1]||'Workspace'
  const running=missions.filter(m=>!['completed','cancelled','failed'].includes(m.status)).length
  return <div className={'ncc omega-experience '+(collapsed?'collapsed':'')}>
    <aside className="ncc-rail omega-command-rail">
      <button className="ncc-brand" aria-label="NEXUS command center" onClick={()=>{setActive('mission');setModuleQuery('')}}><NexusMark/><div><strong>NEXUS<span> Ω</span></strong><small>OMEGA COMMAND</small></div></button>
      <div className="omega-workspace-identity"><span className="omega-workspace-avatar">{(company?.name||'Workspace').slice(0,1)}</span><div><strong>{company?.name||'Workspace'}</strong><small>Manager workspace</small></div></div>
      <div className="nexus-company-rail"><CompanySwitcher access={access} onSelect={switchCompany}/></div>
      <ExperienceNavigation modules={modules} active={active} query={moduleQuery} setQuery={setModuleQuery} onSelect={setActive}/>
      <div className="ncc-rail-foot"><span className="ncc-avatar">{(access.user.name||'M').slice(0,1)}</span><div><strong>{access.user.name}</strong><small>Manager</small></div><button title="Sign out" aria-label="Sign out" onClick={async()=>{try{await account({op:'logout'},access.user.id);access.refresh()}catch(err){setError((err as Error).message)}}}><LogOut size={17}/></button></div>
    </aside>
    <main className="ncc-main omega-command-main">
      <header className="ncc-topbar omega-command-top">
        <button className="ncc-collapse" aria-label={collapsed?'Expand navigation':'Collapse navigation'} onClick={()=>setCollapsed(v=>!v)}><Menu size={19}/></button>
        <div className="omega-breadcrumb"><span>Workspace</span><span>/</span><strong>{moduleTitle}</strong></div>
        <div className="omega-telemetry" data-state={telemetryStatus}><i/><span>{telemetryStatus==='live'?'Telemetry connected':telemetryStatus==='connecting'?'Connecting':'Reconnecting'}</span></div>
        <div className="ncc-mobile-module"><label>Workspace module<select value={active} onChange={e=>setActive(e.target.value as typeof active)}>{modules.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><button onClick={async()=>{try{await account({op:'logout'},access.user.id);access.refresh()}catch(err){setError((err as Error).message)}}}>Sign out</button></div>
        <div className="ncc-top-actions"><button aria-label="Refresh workspace" title="Refresh workspace" onClick={()=>void refresh()}><RefreshCw size={17}/></button><button aria-label="Open settings" title="Settings" onClick={()=>setActive('settings')}><Settings size={17}/></button></div>
      </header>
      <div className={'nexus-company-main '+(active==='voice'?'nexus-company-live':'')}><CompanySwitcher access={access} onSelect={switchCompany} live={active==='voice'}/></div>
      <div className="omega-command-heading"><div className="omega-module-icon"><CurrentIcon size={27}/></div><div><p>{company?.name||'Workspace'}</p><h1>{moduleTitle}</h1></div><div className="omega-heading-actions"><button className="ncc-ghost" onClick={()=>setActive('omega')}><LayoutGrid size={16}/> Intelligence centers</button><button className="ncc-primary" onClick={()=>setActive('voice')}><Mic size={16}/> Live intelligence</button></div></div>
      <div className="nx-title" aria-hidden="true"><h1>{company?.name||'Workspace'}</h1></div>
      <div className="nx-metrics" aria-hidden="true"><article><span>Active requests</span><b>{activeOrders.length}</b></article><article><span>Completed</span><b>{completed.length}</b></article></div>
      {activeOrders.length===0&&<div className="nx-empty" aria-hidden="true">Workspace is ready.</div>}
      {active==='mission'&&<><section className="omega-command-overview" aria-label="Workspace overview">
       <article className="omega-overview-intro"><NexusMark size="large"/><div><h2>Enterprise operations at a glance</h2><p>Run missions, review authorized evidence and coordinate your workspace.</p></div><button className="ncc-primary" onClick={()=>setActive('omega')}>Explore intelligence centers</button></article>
       <div className="omega-overview-metrics">{[['Active missions',running],['Agent activity profiles',agents.length],['Active requests',activeOrders.length],['Completed requests',completed.length]].map(([label,value])=><article key={label}><span>{label}</span><strong>{value}</strong></article>)}</div>
      </section><div className="omega-shortcuts"><WorkspaceShortcut label="NEXUS Ω LIVE" description="Start a Live Conversation" icon={Mic} open={()=>setActive('voice')}/><WorkspaceShortcut label="Agent Swarm" description="Inspect recorded agent activity" icon={Network} open={()=>setActive('swarm')}/><WorkspaceShortcut label="Workflow Automation" description="Configure authorized workflows" icon={Workflow} open={()=>setActive('workflows')}/></div></>}
      {error&&<div className="ncc-error" role="alert">{error}</div>}
      <div className="omega-module-content" data-module={active}>{render()}</div>
    </main>
  </div>
}
