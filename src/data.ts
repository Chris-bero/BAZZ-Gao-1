export interface ConversationItem {
  id: string;
  number: number;
  questionZh: string;
  /** Optional cleaner Mandarin text specifically for natural TTS pronunciation (e.g., omitting parenthetical notes). */
  questionAudioZh?: string;
  /** Pre-bundled static WAV path inside public/audio/ */
  questionAudioUrl: string;
  questionPinyin: string;
  questionAr: string;
  answerZh: string;
  /** Optional Mandarin text specifically for TTS (e.g., reading "30天" strictly as "三十天"). */
  answerAudioZh?: string;
  /** Pre-bundled static WAV path inside public/audio/ */
  answerAudioUrl: string;
  answerPinyin: string;
  answerAr: string;
  editable?: boolean;
  defaultBookmarked?: boolean;
  /** Related question IDs used to craft realistic exam distractors (e.g., 几节课 vs 几门课). */
  confusableIds: string[];
}

export interface ReadingSentence {
  id: string;
  zh: string;
  pinyin: string;
  ar: string;
}

export interface ReadingPassage {
  id: string;
  number: number;
  titleZh: string;
  titleEn: string;
  titleAr: string;
  textZh: string;
  /** Pre-bundled static WAV path inside public/audio/ */
  audioUrl: string;
  pinyin: string;
  arabic: string;
  sentences: ReadingSentence[];
  defaultBookmarked?: boolean;
}

export interface CustomStudySentence {
  id: string;
  zh: string;
  pinyin: string;
  ar: string;
  createdAt: number;
}

export interface PrebundledAudioEntry {
  filename: string;
  url: string;
  text: string;
  label: string;
}

export const INITIAL_CONVERSATION_ITEMS: ConversationItem[] = [
  {
    id: 'q-1',
    number: 1,
    questionZh: '今天是几月几号？',
    questionAudioUrl: '/audio/q1.wav',
    questionPinyin: 'Jīntiān shì jǐ yuè jǐ hào?',
    questionAr: 'النهاردة كام في الشهر؟',
    answerZh: '二月一号',
    answerAudioUrl: '/audio/a1.wav',
    answerPinyin: 'Èr yuè yī hào',
    answerAr: 'الأول من فبراير (١ فبراير)',
    confusableIds: ['q-2', 'q-4', 'q-11', 'q-13'],
  },
  {
    id: 'q-2',
    number: 2,
    questionZh: '你的生日是几月几号？',
    questionAudioUrl: '/audio/q2.wav',
    questionPinyin: 'Nǐ de shēngrì shì jǐ yuè jǐ hào?',
    questionAr: 'عيد ميلادك امتى؟',
    answerZh: '一月一号',
    answerAudioUrl: '/audio/a2.wav',
    answerPinyin: 'Yī yuè yī hào',
    answerAr: 'الأول من يناير (١ يناير)',
    confusableIds: ['q-1', 'q-4', 'q-3', 'q-11'],
  },
  {
    id: 'q-3',
    number: 3,
    questionZh: '朋友送了你什么礼物？',
    questionAudioUrl: '/audio/q3.wav',
    questionPinyin: 'Péngyou sòng le nǐ shénme lǐwù?',
    questionAr: 'صاحبك جابلك هدية إيه؟',
    answerZh: '电脑，手机',
    answerAudioUrl: '/audio/a3.wav',
    answerPinyin: 'Diànnǎo, shǒujī',
    answerAr: 'كمبيوتر، موبايل',
    confusableIds: ['q-10', 'q-4', 'q-2', 'q-14'],
  },
  {
    id: 'q-4',
    number: 4,
    questionZh: '你的生日怎么过？',
    questionAudioUrl: '/audio/q4.wav',
    questionPinyin: 'Nǐ de shēngrì zěnme guò?',
    questionAr: 'بتحتفل بعيد ميلادك إزاي؟',
    answerZh: '我和朋友一起吃饭',
    answerAudioUrl: '/audio/a4.wav',
    answerPinyin: 'Wǒ hé péngyou yīqǐ chīfàn',
    answerAr: 'باكل مع أصحابي سوا',
    editable: true,
    confusableIds: ['q-2', 'q-3', 'q-1', 'q-5'],
  },
  {
    id: 'q-5',
    number: 5,
    questionZh: '你几点起床？（睡觉）',
    questionAudioZh: '你几点起床？',
    questionAudioUrl: '/audio/q5.wav',
    questionPinyin: 'Nǐ jǐ diǎn qǐchuáng? (Shuìjiào)',
    questionAr: 'بتصحى الساعة كام؟ (بتنام)',
    answerZh: '我七点起床',
    answerAudioUrl: '/audio/a5.wav',
    answerPinyin: 'Wǒ qī diǎn qǐchuáng',
    answerAr: 'بصحى الساعة سبعة',
    editable: true,
    confusableIds: ['q-6', 'q-9', 'q-12', 'q-7'],
  },
  {
    id: 'q-6',
    number: 6,
    questionZh: '每天几点上课？（下课）',
    questionAudioZh: '每天几点上课？',
    questionAudioUrl: '/audio/q6.wav',
    questionPinyin: 'Měitiān jǐ diǎn shàngkè? (Xiàkè)',
    questionAr: 'بتبدأ محاضرات الساعة كام كل يوم؟ (بتخلص)',
    answerZh: '每天八点上课',
    answerAudioUrl: '/audio/a6.wav',
    answerPinyin: 'Měitiān bā diǎn shàngkè',
    answerAr: 'كل يوم المحاضرات بتبدأ الساعة ثمانية',
    editable: true,
    confusableIds: ['q-5', 'q-7', 'q-8', 'q-9'],
  },
  {
    id: 'q-7',
    number: 7,
    questionZh: '有几节课？',
    questionAudioUrl: '/audio/q7.wav',
    questionPinyin: 'Yǒu jǐ jié kè?',
    questionAr: 'عندك كام محاضرة؟',
    answerZh: '三节课',
    answerAudioUrl: '/audio/a7.wav',
    answerPinyin: 'Sān jié kè',
    answerAr: 'تلات محاضرات',
    confusableIds: ['q-8', 'q-6', 'q-9', 'q-10'],
  },
  {
    id: 'q-8',
    number: 8,
    questionZh: '有几门课？',
    questionAudioUrl: '/audio/q8.wav',
    questionPinyin: 'Yǒu jǐ mén kè?',
    questionAr: 'عندك كام مادة؟',
    answerZh: '三门课',
    answerAudioUrl: '/audio/a8.wav',
    answerPinyin: 'Sān mén kè',
    answerAr: 'تلات مواد',
    confusableIds: ['q-7', 'q-6', 'q-9', 'q-10'],
  },
  {
    id: 'q-9',
    number: 9,
    questionZh: '一天学习几个小时？',
    questionAudioUrl: '/audio/q9.wav',
    questionPinyin: 'Yī tiān xuéxí jǐ gè xiǎoshí?',
    questionAr: 'بتذاكر كام ساعة في اليوم؟',
    answerZh: '四个小时',
    answerAudioUrl: '/audio/a9.wav',
    answerPinyin: 'Sì gè xiǎoshí',
    answerAr: 'أربع ساعات',
    confusableIds: ['q-12', 'q-7', 'q-8', 'q-6'],
  },
  {
    id: 'q-10',
    number: 10,
    questionZh: '你的作业是什么？',
    questionAudioUrl: '/audio/q10.wav',
    questionPinyin: 'Nǐ de zuòyè shì shénme?',
    questionAr: 'الواجب بتاعك إيه؟',
    answerZh: '记生词，写汉字，念课文',
    answerAudioUrl: '/audio/a10.wav',
    answerPinyin: 'Jì shēngcí, xiě hànzì, niàn kèwén',
    answerAr: 'حفظ الكلمات الجديدة، كتابة الرموز، قراءة النص',
    confusableIds: ['q-3', 'q-7', 'q-8', 'q-9'],
  },
  {
    id: 'q-11',
    number: 11,
    questionZh: '一个月有多少天？',
    questionAudioUrl: '/audio/q11.wav',
    questionPinyin: 'Yī gè yuè yǒu duōshǎo tiān?',
    questionAr: 'الشهر فيه كام يوم؟',
    answerZh: '30天',
    answerAudioZh: '三十天',
    answerAudioUrl: '/audio/a11.wav',
    answerPinyin: 'Sānshí tiān',
    answerAr: '٣٠ يوم',
    defaultBookmarked: true,
    confusableIds: ['q-13', 'q-12', 'q-1', 'q-9'],
  },
  {
    id: 'q-12',
    number: 12,
    questionZh: '一天有多少个小时？',
    questionAudioUrl: '/audio/q12.wav',
    questionPinyin: 'Yī tiān yǒu duōshǎo gè xiǎoshí?',
    questionAr: 'اليوم فيه كام ساعة؟',
    answerZh: '二十四个小时',
    answerAudioUrl: '/audio/a12.wav',
    answerPinyin: 'Èrshísì gè xiǎoshí',
    answerAr: '٢٤ ساعة',
    defaultBookmarked: true,
    confusableIds: ['q-9', 'q-11', 'q-13', 'q-5'],
  },
  {
    id: 'q-13',
    number: 13,
    questionZh: '一年有多少天？',
    questionAudioUrl: '/audio/q13.wav',
    questionPinyin: 'Yī nián yǒu duōshǎo tiān?',
    questionAr: 'السنة فيها كام يوم؟',
    answerZh: '三百六十五天',
    answerAudioUrl: '/audio/a13.wav',
    answerPinyin: 'Sānbǎi liùshíwǔ tiān',
    answerAr: '٣٦٥ يوم',
    confusableIds: ['q-11', 'q-12', 'q-1', 'q-2'],
  },
  {
    id: 'q-14',
    number: 14,
    questionZh: '中国的首都是哪里？埃及的呢？',
    questionAudioUrl: '/audio/q14.wav',
    questionPinyin: 'Zhōngguó de shǒudū shì nǎlǐ? Āijí de ne?',
    questionAr: 'عاصمة الصين فين؟ ومصر؟',
    answerZh: '北京，开罗',
    answerAudioUrl: '/audio/a14.wav',
    answerPinyin: 'Běijīng, Kāiluó',
    answerAr: 'بكين، القاهرة',
    defaultBookmarked: true,
    confusableIds: ['q-3', 'q-10', 'q-13', 'q-1'],
  },
];

export const INITIAL_READING_PASSAGES: ReadingPassage[] = [
  {
    id: 'p-1',
    number: 1,
    titleZh: '1 家庭',
    titleEn: 'Family',
    titleAr: 'العائلة',
    textZh: '麦克家有七口人，爸爸、妈妈、两个哥哥、姐姐、弟弟和我。爸爸是老师，妈妈不工作，哥哥是医生，他工作很忙。',
    audioUrl: '/audio/p1.wav',
    pinyin:
      'Màikè jiā yǒu qī kǒu rén, bàba, māma, liǎng gè gēge, jiějie, dìdi hé wǒ. Bàba shì lǎoshī, māma bù gōngzuò, gēge shì yīshēng, tā gōngzuò hěn máng.',
    arabic:
      'عائلة مايك تتكون من سبعة أفراد: الأب، الأم، أخوان أكبر، أخت كبرى، أخ أصغر، وأنا. الأب معلم، والأم لا تعمل، والأخ الأكبر طبيب وعمله مزدحم جداً.',
    sentences: [
      {
        id: 'p-1-s1',
        zh: '麦克家有七口人，爸爸、妈妈、两个哥哥、姐姐、弟弟和我。',
        pinyin: 'Màikè jiā yǒu qī kǒu rén, bàba, māma, liǎng gè gēge, jiějie, dìdi hé wǒ.',
        ar: 'عائلة مايك تتكون من سبعة أفراد: الأب، الأم، أخوان أكبر، أخت كبرى، أخ أصغر، وأنا.',
      },
      {
        id: 'p-1-s2',
        zh: '爸爸是老师，妈妈不工作，哥哥是医生，他工作很忙。',
        pinyin: 'Bàba shì lǎoshī, māma bù gōngzuò, gēge shì yīshēng, tā gōngzuò hěn máng.',
        ar: 'الأب معلم، والأم لا تعمل، والأخ الأكبر طبيب وعمله مزدحم جداً.',
      },
    ],
  },
];

export const PREBUNDLED_AUDIO_MANIFEST: PrebundledAudioEntry[] = [
  ...INITIAL_CONVERSATION_ITEMS.map((item) => ({
    filename: `q${item.number}.wav`,
    url: item.questionAudioUrl,
    text: item.questionAudioZh ?? item.questionZh,
    label: `سؤال ${item.number}`,
  })),
  ...INITIAL_CONVERSATION_ITEMS.map((item) => ({
    filename: `a${item.number}.wav`,
    url: item.answerAudioUrl,
    text: item.answerAudioZh ?? item.answerZh,
    label: `إجابة ${item.number}`,
  })),
  ...INITIAL_READING_PASSAGES.map((passage) => ({
    filename: `p${passage.number}.wav`,
    url: passage.audioUrl,
    text: passage.textZh,
    label: `فقرة ${passage.number}: ${passage.titleAr}`,
  })),
];

export const DEFAULT_BOOKMARK_IDS = INITIAL_CONVERSATION_ITEMS.filter((item) => item.defaultBookmarked).map(
  (item) => item.id
);
