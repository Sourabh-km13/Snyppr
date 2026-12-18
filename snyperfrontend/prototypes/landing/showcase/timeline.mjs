export const depthChapters = [
  { name: 'AI analysis', title: 'Inside the setup.', copy: 'Separate the entry zone, targets and invalidation to see how a setup is built.', note: 'Illustrative chart reconstruction', at: 0 },
  { name: 'Copilot', title: 'Ask the next question.', copy: 'Bring a question about market structure or risk to the Copilot conversation.', note: 'Application capture · Copilot preview', at: .43 },
  { name: 'Market sessions', title: 'Read the overlap.', copy: 'Follow Sydney, Tokyo, London and New York across one trading day.', note: 'Application capture · Session clock', at: .68 },
  { name: 'Economic calendar', title: 'See what comes next.', copy: 'Read the scheduled release, its importance and its time in your display timezone.', note: 'Application capture · Economic calendar', at: .95 }
]
export const chapters = [
  {name:'AI analysis', title:'Beyond the candlesticks.', copy:'Understand the reasoning behind a market setup. Snyppr’s AI analysis explains the entry, targets and what would invalidate the idea.', note:'BTC/USDT · Published demo setup', at:0},
  {name:'Copilot', title:'Follow your curiosity.', copy:'Ask Copilot about a chart pattern or a risk concept. Explore the reasoning one question at a time.', note:'Application capture · Copilot preview', at:.36},
  {name:'Market sessions', title:'Know who’s trading.', copy:'See when the major FX sessions open, close and overlap in your time zone.', note:'Application capture · FX session clock', at:.52},
  {name:'News & calendar', title:'Put a move in context.', copy:'Read central bank headlines alongside the economic release calendar. See what was said and what’s scheduled next.', note:'Application captures · News and calendar', at:.69},
  {name:'Consultation', title:'Bring an expert in.', copy:'Discuss a chart one-on-one with an expert. Ask about the AI analysis and work through the parts you want to understand.', note:'Premium consultation · Meetings take place on Google Meet', at:.87}
]
const clamp = x => Math.max(0, Math.min(1,x))
function ramp(p,a,b) { const x=clamp((p-a)/(b-a)); return x*x*(3-2*x) }
export function frame(progress, deep) {
  const p=clamp(progress), joins=deep?[[.23,.39],[.49,.64],[.75,.91]]:[[.22,.32],[.42,.49],[.57,.64],[.75,.84]]
  const wipes=joins.map(([a,b])=>ramp(p,a,b))
  const beat=wipes.reduce((sum,x)=>sum+x,0)
  const travel=wipes.reduce((sum,x)=>sum+Math.sin(Math.PI*x),0)
  const spread=1-ramp(p,.05,deep?.215:.138)
  const chapter=Math.round(beat)
  const start=chapter===0?0:(joins[chapter-1][0]+joins[chapter-1][1])/2
  const end=chapter===joins.length?1:(joins[chapter][0]+joins[chapter][1])/2
  return {progress:p,chapter,chapterProgress:clamp((p-start)/(end-start)),beat,wipes,spread,
    pitch:spread*(deep?45:18)+travel*(deep?24:6),yaw:spread*(deep?-18:-8)+travel*(deep?24:3),
    roll:spread*(deep?-7:-4),scale:1+travel*(deep?.43:.045)-spread*.06,
    drift:travel*(deep?-8:1),cut:wipes[0],rail:deep?ramp(p,.65,.89):ramp(p,.54,.65),
    chart:deep?0:ramp(p,.14,.175), discussion:deep?0:ramp(p,.835,.917),
    appointment:deep?0:ramp(p,.93,.975)}
}
