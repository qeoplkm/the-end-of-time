/**
 * Every line of interface copy, in both languages. The twelve moments live in moments.js.
 * English is the default. `?lang=zh` or the button in the corner switches to Chinese.
 */
const STORE = 'end-of-time:lang';

const EN_NUMBERS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
    ' ',
  );
const enNumber = (n) => (n <= 20 ? EN_NUMBERS[n] : `twenty-${EN_NUMBERS[n - 20]}`);

/** "It is twenty minutes past four in the afternoon." */
function clockWordsEn(date) {
  const minute = date.getMinutes();
  const past = minute <= 30;
  const hour = (date.getHours() + (past ? 0 : 1)) % 24;
  const left = past ? minute : 60 - minute;

  let name = enNumber(hour % 12 || 12);
  if (hour === 0) name = 'midnight';
  else if (hour === 12) name = 'noon';
  else if (minute === 0) name += ' o’clock';

  let part = '';
  if (hour % 12 !== 0)
    part =
      hour < 12 ? ' in the morning' : hour < 18 ? ' in the afternoon' : hour < 21 ? ' in the evening' : ' at night';

  if (minute === 0) return `It is ${name}${part}.`;
  const amount = left === 15 ? 'a quarter' : left === 30 ? 'half' : `${enNumber(left)} minute${left === 1 ? '' : 's'}`;
  return `It is ${amount} ${past ? 'past' : 'to'} ${name}${part}.`;
}

const ZH_DIGITS = '零一二三四五六七八九十';
const zhNumber = (n) => {
  const ones = n % 10 ? ZH_DIGITS[n % 10] : '';
  if (n <= 10) return ZH_DIGITS[n];
  return (n < 20 ? '十' : ZH_DIGITS[Math.floor(n / 10)] + '十') + ones;
};

/** 「现在是下午四点二十分。」 */
function clockWordsZh(date) {
  const h = date.getHours();
  const m = date.getMinutes();
  const part =
    h < 5 ? '凌晨' : h < 8 ? '清晨' : h < 12 ? '上午' : h < 13 ? '中午' : h < 18 ? '下午' : h < 19 ? '傍晚' : '晚上';
  const h12 = h === 0 ? 0 : h % 12 || 12;
  const minutes = m === 0 ? '整' : m < 10 ? `零${ZH_DIGITS[m]}分` : `${zhNumber(m)}分`;
  return `现在是${part}${h12 === 2 ? '两' : zhNumber(h12)}点${minutes}。`;
}

export const COPY = {
  en: {
    htmlLang: 'en',
    title: 'The End of Time',
    heading: ['The End', 'of Time'],
    intro: ['The last clock stopped at one minute to midnight.', 'Its twelve hours lie scattered across this sea.'],
    loading: ['Arriving'],
    enter: ['Step in'],
    hint: [
      'Drag to look around, scroll to move closer, hold to turn time back.',
      'Click the scattered numerals to return them to the clock.',
    ],
    hintTouch: [
      'Drag to look around, pinch to move closer, hold to turn time back.',
      'Tap the scattered numerals to return them to the clock.',
    ],
    zero: 'Midnight',
    dawn: ['Time', 'begins', 'again.'],
    again: ['Return to', 'the end'],
    soundOn: 'Sound on',
    soundOff: 'Sound off',
    scene: 'A 3D scene: a colossal broken clock with a black hole at its centre, hanging over a black sea',
    dial: 'The twelve hours',
    find: (h) => `Find hour ${h}`,
    found: (h, line) => `Hour ${h}: ${line}`,
    clock: clockWordsEn,
    errorWebGL:
      'This browser does not support the WebGL 2 features the scene needs. Open it in a current version of Chrome, Edge or Safari.',
    errorLoad: 'The scene did not load. Refresh the page to try again.',
    errorLost: 'The graphics card dropped the picture. Refresh the page to start again.',
  },
  zh: {
    htmlLang: 'zh-CN',
    title: '时间的尽头',
    heading: ['时间的尽头'],
    intro: ['最后一座钟停在十一点五十九分。', '它的十二个时刻，散落在这片海上。'],
    loading: ['正在抵达'],
    enter: ['走进去'],
    hint: ['拖动环顾，滚轮靠近，长按让时间倒流。', '点亮海上的数字，把它们还给钟。'],
    hintTouch: ['拖动环顾，双指靠近，长按让时间倒流。', '点亮海上的数字，把它们还给钟。'],
    zero: '零点',
    dawn: ['时间，', '重新开始。'],
    again: ['回到尽头'],
    soundOn: '声音开',
    soundOff: '声音关',
    scene: '三维场景：以黑洞为圆心的巨钟悬在黑色海面上',
    dial: '十二个时刻',
    find: (h) => `寻找第 ${h} 个时刻`,
    found: (h, line) => `第 ${h} 个时刻：${line}`,
    clock: clockWordsZh,
    errorWebGL: '这台设备的浏览器不支持所需的 WebGL 2 特性。请换用新版 Chrome、Edge 或 Safari 打开。',
    errorLoad: '场景没有加载成功。请刷新页面再试一次。',
    errorLost: '显卡暂时中断了画面。刷新页面可以重新开始。',
  },
};

/** An explicit ?lang= wins, then the visitor's last choice, then English. */
export function initialLang() {
  const asked = new URLSearchParams(location.search).get('lang');
  if (asked) return asked.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  try {
    return localStorage.getItem(STORE) === 'zh' ? 'zh' : 'en';
  } catch {
    return 'en'; // storage is blocked in some sandboxed frames
  }
}

export function rememberLang(lang) {
  try {
    localStorage.setItem(STORE, lang);
    const url = new URL(location.href);
    if (url.searchParams.has('lang')) {
      url.searchParams.set('lang', lang);
      history.replaceState(null, '', url);
    }
  } catch {
    // The choice simply lasts for this visit.
  }
}
