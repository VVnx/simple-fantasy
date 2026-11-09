import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, all) => {
  if (value.startsWith('--')) pairs.push([value.slice(2), all[i + 1]]);
  return pairs;
}, []));
for (const key of ['input', 'template', 'output']) assert(args[key], `Missing --${key}`);
assert(path.resolve(args.output) !== path.resolve(args.template), 'Preserve the input template');
const raw = JSON.parse(await fs.readFile(args.input, 'utf8'));
assert.equal(raw.leagueStatus, 'Final results', 'This builder requires a completed Yahoo week');
assert(Number.isInteger(raw.week) && raw.week > 0);
assert.match(raw.startDate, /^\d{4}-\d{2}-\d{2}$/);
assert.match(raw.endDate, /^\d{4}-\d{2}-\d{2}$/);
assert.equal(Date.parse(raw.endDate) - Date.parse(raw.startDate), 6 * 86400000);
assert.equal(raw.matches.length, 7, 'The supplied template has 14 team slots');
const number = value => {
  assert.match(String(value), /^(?:\d+(?:\.\d+)?|\.\d+)\*?$/);
  const n = Number(String(value).replace(/\*$/, ''));
  assert(Number.isFinite(n));
  return n;
};
const pair = value => {
  assert.match(value, /^\d+\/\d+$/);
  return value.split('/').map(Number);
};
const beijing = instant => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
}).format(new Date(instant));
const dates = raw.matches.map(m => m.capturedAt).sort();
const collected = `${beijing(dates[0])}—${beijing(dates.at(-1)).slice(11)}`;
const teams = new Map();
for (const [i, match] of raw.matches.entries()) {
  const url = new URL(match.url);
  assert.equal(url.hostname, 'basketball.fantasysports.yahoo.com');
  assert.equal(url.pathname, `/nba/${raw.leagueId}/matchup`);
  assert.equal(url.searchParams.get('week'), String(raw.week));
  assert.equal(url.searchParams.get('date'), 'totals');
  assert(Number.isFinite(Date.parse(match.capturedAt)));
  assert.match(match.status, /^0 Remaining \d+\/\d+ Games Played \d+\/\d+ Remaining 0$/);
  const played = match.status.match(/0 Remaining (\d+)\/(\d+) Games Played (\d+)\/(\d+) Remaining 0/);
  assert.equal(played[1], played[2]); assert.equal(played[3], played[4]);
  assert.equal(match.rows.length, 2);
  for (const [side, row] of match.rows.entries()) {
    assert.equal(row.length, 15);
    assert(row[0] && !teams.has(row[0]), 'A team is missing or appears twice');
    const [fgm, fga] = pair(row[1]); const [ftm, fta] = pair(row[3]);
    const counting = row.slice(5, 12).map(number); const dd = number(row[13]);
    const inputs = [fgm, fga, ftm, fta, ...counting, dd];
    assert(inputs.every(n => Number.isSafeInteger(n) && n >= 0));
    assert(fga > 0 && fta > 0 && counting[6] > 0, 'Zero denominators need a verified Yahoo rule');
    assert(fgm <= fga && ftm <= fta && counting[0] <= fgm);
    assert.equal(counting[1], 2 * fgm + counting[0] + ftm, 'Point totals disagree with shooting totals');
    const display = [row[2], row[4], row[12]].map(number);
    const ratios = [fgm / fga, ftm / fta, counting[3] / counting[6]];
    display.forEach((v, j) => assert.equal(v, Number(ratios[j].toFixed(j === 2 ? 2 : 3)), 'Displayed ratio differs from raw totals'));
    teams.set(row[0], {name: row[0], inputs, display, match: i + 1, yahooWins: number(row[14]), id: url.searchParams.get(side ? 'mid2' : 'mid1')});
  }
}
assert.equal(teams.size, 14);
assert(teams.has(raw.selectedTeam));
const metrics = (team, rounded = false) => {
  const [fgm, fga, ftm, fta, threes, pts, reb, ast, st, blk, to, dd] = team.inputs;
  const ratios = [fgm / fga, ftm / fta, ast / to].map((v, i) => rounded ? Number(v.toFixed(i === 2 ? 2 : 3)) : v);
  return [ratios[0], ratios[1], threes, pts, reb, ast, st, blk, to, ratios[2], dd];
};
const compare = (a, b, rounded = false) => {
  const av = metrics(a, rounded), bv = metrics(b, rounded);
  const categories = av.map((v, i) => (v === bv[i] ? '平' : ((v > bv[i]) !== (i === 8) ? '胜' : '负')));
  const counts = ['胜', '负', '平'].map(s => categories.filter(v => v === s).length);
  return {categories, counts, score: counts.join('-')};
};
for (const match of raw.matches) {
  const [a, b] = match.rows.map(row => teams.get(row[0]));
  const result = compare(a, b);
  assert.equal(result.counts[0], a.yahooWins, `Yahoo mismatch: ${a.name}`);
  assert.equal(result.counts[1], b.yahooWins, `Yahoo mismatch: ${b.name}`);
}

const wb = await SpreadsheetFile.importXlsx(await FileBlob.load(args.template));
const main = wb.worksheets.getItem('我的对阵');
const matrix = wb.worksheets.getItem('全联盟对阵');
const source = wb.worksheets.getItem('球队数据');
assert.equal(wb.worksheets.getItemAt(0).name, '我的对阵');
assert.equal(wb.worksheets.getItemAt(1).name, '全联盟对阵');
assert.equal(wb.worksheets.getItemAt(2).name, '球队数据');
const oldOrder = source.getRange('A6:A19').values.flat();
const order = oldOrder.every(name => teams.has(name)) && new Set(oldOrder).size === 14
  ? oldOrder : [...teams.keys()];
assert(source.getRange('T6').formulas[0][0], 'Template comparison formulas are missing');
assert(matrix.getRange('C6').formulas[0][0], 'Template matrix formulas are missing');
assert(main.getRange('P12').formulas[0][0], 'Template output formulas are missing');
source.getRange('A6:R19').values = order.map(name => {
  const t = teams.get(name);
  return [t.name, ...t.inputs, t.match, t.yahooWins, ...t.display];
});
main.getRange('B4').values = [[raw.selectedTeam]];
main.getRange('B5').values = [['精确比率']];
main.getRange('A2').values = [[`Week ${raw.week}：我的对阵得分`]];
main.getRange('A3').values = [[`${raw.leagueName}（${raw.leagueId}） ${raw.startDate}—${raw.endDate} 已结束 北京时间 ${collected} 采集`]];
main.getRange('A28').values = [[`基于 Week ${raw.week} 实际统计进行假设对阵。更新“球队数据”黄色输入后，结果自动重算。`]];
const collisions = [];
for (const match of raw.matches) {
  const [a, b] = match.rows.map(row => teams.get(row[0]));
  for (const [i, label] of [[0, 'FG%'], [1, 'FT%'], [9, 'A/T']]) {
    if (metrics(a, true)[i] === metrics(b, true)[i] && metrics(a)[i] !== metrics(b)[i]) {
      collisions.push({a: a.name, b: b.name, category: label, displayed: metrics(a, true)[i], exactA: metrics(a)[i], exactB: metrics(b)[i]});
    }
  }
}
const short = name => name.replace(/'s .*$/, '');
main.getRange('A29').values = [[collisions.length
  ? collisions.map(c => `${short(c.a)}/${short(c.b)} 的 ${c.category} 均显示 ${c.displayed}，精确值不同`).join('；') + '。实际赛果见“球队数据”。'
  : '精确比率按原始总量计算；网页显示相同的比率可能仍有差异。实际赛果见“球队数据”。']];
matrix.getRange('A2').values = [[`Week ${raw.week}：全联盟假设对阵`]];
source.getRange('A2').values = [[`Week ${raw.week}：球队统计与来源`]];
source.getRange('A21').values = [[`周次：${raw.startDate}—${raw.endDate}。Yahoo 显示 Final results；${raw.correctionNotice ? '页面仍提示统计可能更正，以下为采集时点快照。' : '以下为采集时点快照。'}`]];
source.getRange('A22').values = [[`来源：已登录 Yahoo 联盟 ${raw.leagueId} 的 7 场 Week ${raw.week} Totals 页面；14 队均已结束且无剩余场次。网页比率保留于 P:R。`]];
source.getRange('G23').values = [[`Yahoo Week ${raw.week} 来源页面`]];
for (const [i, match] of raw.matches.entries()) {
  const [a, b] = match.rows.map(row => teams.get(row[0]));
  source.getRange(`A${24 + i}`).values = [[`${i + 1}  ${a.name}  ${compare(a, b).score}  ${b.name}`]];
  source.getRange(`G${24 + i}`).values = [[match.url]];
  source.getRange(`P${24 + i}`).values = [[beijing(match.capturedAt)]];
}

function verify(rounded) {
  const values = matrix.getRange('B6:O19').values;
  let count = 0;
  for (let i = 0; i < order.length; i++) for (let j = 0; j < order.length; j++) {
    assert.equal(values[i][j] ?? '', i === j ? '' : compare(teams.get(order[i]), teams.get(order[j]), rounded).score, `Matrix mismatch ${order[i]} / ${order[j]}`);
    if (i !== j) count++;
  }
  const who = main.getRange('B4').values[0][0];
  const results = main.getRange('B11:Q24').values;
  for (const [i, name] of order.entries()) {
    if (who === name) { assert(results[i].every(v => v === null || v === '')); continue; }
    const expected = compare(teams.get(who), teams.get(name), rounded);
    assert.deepEqual(results[i].slice(0, 11), expected.categories);
    assert.deepEqual(results[i].slice(11, 14), expected.counts);
    assert.equal(results[i][14], expected.score);
    assert.equal(results[i][15], expected.counts[0] + expected.counts[2] * 0.5);
  }
  return count;
}
wb.recalculate();
const exactEntries = verify(false);
for (const name of order) { main.getRange('B4').values = [[name]]; verify(false); }
main.getRange('B4').values = [[raw.selectedTeam]];
main.getRange('B5').values = [['网页精度']]; verify(true);
main.getRange('B5').values = [['精确比率']];
const firstPoints = source.getRange('G6').values[0][0];
main.getRange('B4').values = [[order[0]]];
source.getRange('G6').values = [[0]];
assert.equal(source.getRange('W6').values[0][0], 0, 'Zero input was not preserved');
assert.equal(main.getRange('E8').values[0][0], 0, 'Selected team points did not recalculate');
assert.equal(main.getRange('E12').values[0][0], '负', 'Points category did not recalculate');
source.getRange('G6').values = [[null]];
assert.equal(source.getRange('S6').values[0][0], '待补/检查');
assert.equal(matrix.getRange('C6').values[0][0], '待补', 'Missing input produced a valid-looking score');
assert.equal(main.getRange('E12').values[0][0], '待补', 'Missing input disappeared from the selected team comparison');
source.getRange('G6').values = [[firstPoints]];
main.getRange('B4').values = [[raw.selectedTeam]];
wb.recalculate(); verify(false);
if (args.expected) {
  const independent = JSON.parse(await fs.readFile(args.expected, 'utf8'));
  const actual = matrix.getRange('B6:O19').values;
  for (let i = 0; i < 14; i++) for (let j = 0; j < 14; j++) {
    if (i !== j) assert.equal(actual[i][j], independent.matrix[order[i]][order[j]].join('-'));
  }
}
const errors = await wb.inspect({kind:'match',searchTerm:'#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!|#SPILL!|#CALC!',options:{useRegex:true,maxResults:50},maxChars:2500});
console.log(errors.ndjson);
for (const sheet of [main, matrix, source]) {
  assert(!sheet.getUsedRange().values.flat().some(v => typeof v === 'string' && /^#(?:REF!|DIV\/0!|VALUE!|NAME\?|N\/A|NUM!|NULL!|SPILL!|CALC!)/.test(v)), 'Workbook contains a formula error');
}
const outputDir = path.dirname(path.resolve(args.output));
await fs.mkdir(outputDir, {recursive:true});
const reviewDir = args['render-dir'] || outputDir;
await fs.mkdir(reviewDir, {recursive:true});
for (const [name, range] of [['我的对阵', 'A1:Q30'], ['全联盟对阵', 'A1:O20'], ['球队数据', 'A1:AD34']]) {
  const image = await wb.render({sheetName:name,range,scale:1,format:'png'});
  await fs.writeFile(path.join(reviewDir, `${name}.png`), new Uint8Array(await image.arrayBuffer()));
}
const output = await SpreadsheetFile.exportXlsx(wb);
await output.save(args.output);
const summary = {
  league:raw.leagueName, week:raw.week, startDate:raw.startDate, endDate:raw.endDate,
  capturedAt:collected, teams:teams.size, actualMatchups:7, exactMatrixEntries:exactEntries,
  verifiedSelections:order.length, displayModeVerified:true, missingAndZeroInputsVerified:true,
  precisionCases:collisions, teamOrder:order,
  selectedTeam:raw.selectedTeam,
  actualResults:raw.matches.map(m => ({a:m.rows[0][0],b:m.rows[1][0],score:compare(teams.get(m.rows[0][0]),teams.get(m.rows[1][0])).score})),
  hypotheticalResults:order.filter(name=>name!==raw.selectedTeam).map(name=>({opponent:name,...compare(teams.get(raw.selectedTeam),teams.get(name))})),
  formulaErrors:errors.ndjson,
};
await fs.writeFile(path.join(reviewDir,'verification.json'),JSON.stringify(summary,null,2));
console.log(JSON.stringify({output:args.output,teams:teams.size,exactMatrixEntries:exactEntries,precisionCases:collisions.length}));
