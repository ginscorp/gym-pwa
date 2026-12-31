// Localise generated narrative only. Never edit rows, comments or stored snapshots.
import { inEnglish, uiLabel } from './ui-language.js';
import { catalogExerciseDisplay, withExerciseNames } from '../config/exercise-names.js';
import { catalogExerciseId, statisticsExerciseId } from '../config/training-config.js?v=27';

function narrative(text) {
  return text.replace(/(\d)[\u00A0\u202F](?=\d)/g, '$1,').replace(/(\d),(\d{1,2}) кг/g,'$1.$2 kg').replace(/^За период: (.+) и (.+)\.$/, 'In this period: $1 and $2.')
    .replace(/^За выбранный период завершённых тренировок нет\.$/, 'No completed workouts in this period.')
    .replace(/^Архив .* показан по исходным датам.*$/, 'Historical entries use their original dates. Their weights, volume and duration are excluded from verified totals.')
    .replace(/^Рабочие подходы · оценка: (\d+) из (\d+)\. Рабочий объём: (.+) (?:кг|kg)\.$/, 'Estimated working sets: $1 of $2. Working volume: $3 kg.')
    .replace(/^По сравнению с предыдущими (\d+) днями: (.+)$/, 'Compared with the previous $1 days: $2')
    .replace(/^Для сравнения с предыдущим равным периодом истории пока недостаточно\.$/, 'Not enough history to compare with the previous period.')
    .replace(/^Новых рекордов веса при том же количестве повторений в этом периоде нет\..*$/, 'No new weight records for the same rep count. The first result is the baseline.')
    .replace(/^Тренировки отмечены в (\d+) из (\d+) календарных недель периода.*$/, 'Active in $1 of $2 weeks. The first and last weeks may be partial.')
    .replace(/^Время известно для (\d+) из (\d+) тренировок; у (\d+) оно приблизительное\.$/, 'Duration available for $1 of $2 workouts. $3 estimated.')
    .replace(/(\d+) (трениров(?:ка|ок|ки)|подход(?:а|ов)?)/g, (_,n,label) => n + ' ' + (label.startsWith('трен')?'workout':'set') + (n==='1'?'':'s'));
}
export function reportForDisplay(report) {
  if (!inEnglish() || !report) return report;
  const exercises = report.exercises.map(entry => {
    const source={exercise_id:entry.id,exercise_name_ru:entry.name};
    const labels=statisticsExerciseId(entry.id)===catalogExerciseId(entry.id) ? catalogExerciseDisplay(source) : withExerciseNames(source);
    return {...entry,e1rmBasis:uiLabel(entry.e1rmBasis),name:labels.exercise_name_en || uiLabel(entry.name)};
  });
  const byId = new Map(report.records.map(r=>[r.setId,r]));
  const insights = report.insights.map(item=>{
    const r = item.kind==='record' && byId.get(item.setId);
    if(!r) return {...item,text:narrative(item.text)};
    const name=exercises.find(e=>e.id===r.exerciseId)?.name || r.exerciseId;
    return {...item,text:`${name} · ${r.weight} kg × ${r.reps}. Previous best at the same reps: ${r.previousWeight} kg.`};
  });
  return {...report,title:uiLabel(report.title),exercises,insights};
}
