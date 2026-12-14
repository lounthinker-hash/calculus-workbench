import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildSectionSources } from './sectionSources.js';

function fixture(t) {
  const courseRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-sources-'));
  t.after(() => fs.rmSync(courseRoot, { recursive: true, force: true }));
  function write(file, text) {
    const full = path.join(courseRoot, 'workbench', file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return { courseRoot, write };
}

test('reads only the matching eighth-edition material, with original problem and video coordinates', t => {
  const { courseRoot, write } = fixture(t);
  write('references/textbook/第四章/4.3_分部积分法.md',
    '# §4.3 分部积分法\n> P.204–208\n## 习题 4-3\n### 18｜P.208\n真实教材题面\n**答案**：答案另见原稿');
  write('courseware/第四章/D4_3分部积分.md', '## Slide 3\n课堂板书');
  write('courseware/第四章/D4_30其他课件.md', '不应选入的课件');
  write('references/homework/第四章/4.3_作业01_分部积分法.md', '# §4.3 配套作业\n### 第 4 题\n真实平时作业题');
  write('references/homework/第四章/4.30_作业99.md', '不应选入的作业');
  write('references/题目索引.md', [
    '| 期末卷 | 2000-2001 A卷 四、第 1 题 | 计算 | 7 分 | §4.3 | 模拟例题 |',
    '| 练习集 | 练习集 四、计算题 18 | 计算 | - | §4.3、§4.2 | 练习集原题 |',
    '| KIRA 基础篇例题 | 第四章 【例2.1】（PDF 100） | 计算 | - | §4.3 | 原书重号 |',
    '| KIRA 强化篇例题 | 第五章 【例3.6】（PDF 77） | 计算 | - | §5.3、§4.3 | 跨章 |',
    '| 练习集 | 练习集 四、计算题 99 | 计算 | - | §4.30 | 其他小节 |',
    '## 拓展备查',
    '| 练习集 | 练习集 四、计算题 98 | 计算 | - | §4.3 | 备查题 |',
  ].join('\n'));
  write('references/exams/2000-2001_期末A卷.md',
    '## 一、填空题\n### 第 1 题｜§2.1\n错误大题号\n## 四、计算题\n### 第 1 题｜§4.3\n正确期末题面');
  write('references/practice/练习集.md', '## 四、计算题\n### 18｜§4.3\n正确练习题面');
  write('references/kira/基础篇/第四章_不定积分.md',
    '## PDF 97（印刷 P.94）\n**【例2.1】** 错误重号题\n## PDF 100（印刷 P.97）\n**【例2.1】** 正确重号题');
  write('references/kira/强化篇/第五章_定积分.md',
    '## PDF 77（印刷 P.74）\n**【例3.6】** 跨章原题');
  write('references/videos/§4.1–4.3 积分/学习笔记.md',
    '## 第一节｜§4.1\n### 不相关演示 [01:00](https://www.bilibili.com/video/BV123/?t=60)\n## 第三节｜§4.3\n### 对应演示 [02:00](https://www.bilibili.com/video/BV123/?t=120)');

  const text = buildSectionSources({ courseRoot, chapter: { title: '§4.3 分部积分法' }, mode: 'verify' });
  for (const expected of ['4.3_分部积分法.md','L4 18｜P.208','真实教材题面','课堂板书','真实平时作业题','正确期末题面',
    '正确练习题面','正确重号题','跨章原题','对应演示','?t=120','2000-2001_期末A卷.md:L5']) {
    assert.ok(text.includes(expected), expected);
  }
  for (const wrong of ['错误大题号','不应选入','备查题','其他小节','错误重号题','不相关演示']) {
    assert.ok(!text.includes(wrong), wrong);
  }
});

test('whole-chapter sources respect the specified plan, and a missing section explicitly lacks evidence', t => {
  const { courseRoot, write } = fixture(t);
  write('references/textbook/第四章/4.2_换元积分法.md', '# 正文');
  write('references/textbook/第四章/4.3_分部积分法.md', '# 正文');
  write('references/textbook/第四章/4.5_选读.md', '# 第四章选读');
  write('references/textbook/第四章/总习题四.md', '# 总习题');
  write('references/textbook/第五章/总习题五.md', '# 其他章');
  write('courseware/第四章/D4复习.md', '# D4 复习\n## Slide 1\n题型归纳与易错点');
  write('courseware/第五章/D5复习.md', '## Slide 1\n第五章复习内容');
  const unit = { plan: [{ key: '4.2', title: '换元积分法' }, { key: '4.5', title: '选读' }] };
  const overview = buildSectionSources({ courseRoot, unit, mode: 'overview' });
  assert.match(overview, /4\.2_换元积分法/);
  assert.match(overview, /总习题四/);
  assert.match(overview, /章末复习课件 courseware\/第四章\/D4复习\.md\n[\s\S]*题型归纳与易错点/);
  assert.doesNotMatch(overview, /D5复习|第五章复习内容/);
  assert.match(buildSectionSources({ courseRoot, unit, mode: 'capstone' }), /D4复习/);
  assert.doesNotMatch(overview, /分部积分法|总习题五|§4\.5|4\.5_选读/);
  const verify = buildSectionSources({ courseRoot, unit, chapter: { title: '换元积分法' }, mode: 'verify' });
  assert.match(verify, /4\.2_换元积分法/);
  assert.doesNotMatch(verify, /D4复习/);
  assert.match(buildSectionSources({ courseRoot, chapter: { sectionKey: '4.20' } }), /教材转写缺失/);
});
