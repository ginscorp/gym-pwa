import { uiText, uiLabel, uiFormat } from "./ui-language.js";
// Coordinates use the same local calendar as chartTimestamp, independent of the host time zone.
const DAY=86400000, OFFSET=0;
const dayStart=x=>Math.floor((x+OFFSET)/DAY)*DAY-OFFSET;
const short=x=>new Date(x+OFFSET).toISOString().slice(0,10).split("-").reverse().join(".");
const month=uiFormat(Intl.DateTimeFormat, {month:"long",year:"numeric",timeZone:"UTC"});
const labels={month:"по месяцам",week:"по неделям",day:"по дням",session:"по тренировкам"};
const number=uiFormat(Intl.NumberFormat, {maximumFractionDigits:2});

function bounds(x,unit) {
  const d=dayStart(x);
  const local=new Date(d+OFFSET);
  if (unit==="month") {
    const start=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),1)-OFFSET;
    return [start,Date.UTC(local.getUTCFullYear(),local.getUTCMonth()+1,1)-OFFSET-1];
  }
  if (unit==="week") {
    const monday=d-(local.getUTCDay()+6)%7*DAY;
    return [monday,monday+7*DAY-1];
  }
  return [d,d+DAY-1];
}

// Only additive metrics go through this projection. Never fill gaps or alter point identities.
export function volumeScale(points,{min,max},key,width) {
  if (!["volume","setCount"].includes(key)) throw new TypeError("Only additive metrics");
  const visible=points.filter(p=>p.x>=min && p.x<=max);
  const days=(max-min+1)/DAY;
  const repeated=new Set(visible.map(p=>dayStart(p.x))).size!==visible.length;
  const unit=visible.length<2?"session":days>380?"month":days>93?"week":days>1.01 && repeated?"day":"session";
  const label=uiLabel(labels[unit]);
  const span={month:28,week:7,day:1,session:1}[unit];
  const thickness=Math.max(1.5,Math.min(38,(width || 320)*0.76*span/Math.max(1,days)));
  if (unit==="session") return {data:visible,unit,label,thickness:visible.length===1?22:thickness};
  const groups=new Map();
  for (const p of visible) {
    const [left,right]=bounds(p.x,unit);
    if (!groups.has(left)) {
      const lo=Math.max(left,min), hi=Math.min(right,max);
      const full=lo===left && hi===right;
      const title=unit==="month" && full?month.format(left+OFFSET):short(lo)+(short(lo)===short(hi)?"":" – "+short(hi));
      groups.set(left,{x:(lo+hi)/2,y:0,title,interval:[lo,hi],count:0});
    }
    const group=groups.get(left);
    group.y+=p.y;
    group.count++;
  }
  const data=Array.from(groups.values(),g=>{
    g.y=Math.round(g.y*1e6)/1e6;
    g.valueLabel=number.format(g.y)+(key==="volume"?uiText(" кг", " kg"):"")+uiText(" · тренировок ", " · workouts ")+g.count;
    return g;
  });
  return {data,unit,label,thickness};
}
