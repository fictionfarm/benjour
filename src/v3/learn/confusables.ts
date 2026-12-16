/* 语法与错题: pairs of words a Chinese speaker mixes up because one Chinese word covers both. They are about
   which word, not which form: the grammar points on the left and the tense table hold the forms. Examples are our own. */
export interface Confusable { id: string; level: 'A1' | 'A2' | 'B1' | 'B2'; zh: string; words: { fr: string; use: string; example: string }[] }

export const CONFUSABLES: Confusable[] = [
  { id: 'savoir', level: 'A1', zh: '知道、认识', words: [
    { fr: 'savoir', use: '知道一件事、会做一件事；后接不定式或从句', example: 'Je sais nager.' },
    { fr: 'connaître', use: '认识人、了解地方；只能接名词', example: 'Je connais bien ce quartier.' }] },
  { id: 'an', level: 'A1', zh: '年', words: [
    { fr: 'an', use: '数几年、说年龄', example: 'Elle a vingt ans.' },
    { fr: 'année', use: '强调一整年，或前面有形容词、序数词', example: 'C’est ma première année ici.' }] },
  { id: 'visiter', level: 'A1', zh: '参观、看望', words: [
    { fr: 'visiter', use: '参观地方', example: 'Nous visitons le musée.' },
    { fr: 'rendre visite à', use: '看望人', example: 'Je rends visite à ma tante.' }] },
  { id: 'ecouter', level: 'A1', zh: '听', words: [
    { fr: 'écouter', use: '主动去听；后面不加 à', example: 'J’écoute la radio.' },
    { fr: 'entendre', use: '听见了', example: 'J’entends un bruit.' }] },
  { id: 'regarder', level: 'A1', zh: '看', words: [
    { fr: 'regarder', use: '盯着看一段时间', example: 'On regarde un film.' },
    { fr: 'voir', use: '看见；去看电影也说 voir', example: 'Tu vois la tour, là-bas ?' }] },
  { id: 'tres', level: 'A1', zh: '很', words: [
    { fr: 'très', use: '放在形容词、副词前', example: 'Il est très fatigué.' },
    { fr: 'beaucoup', use: '修饰动词，或 beaucoup de 加名词', example: 'Il travaille beaucoup.' }] },
  { id: 'bon', level: 'A1', zh: '好', words: [
    { fr: 'bon', use: '形容词，修饰名词', example: 'C’est un bon restaurant.' },
    { fr: 'bien', use: '副词，修饰动词', example: 'On mange bien ici.' }] },

  { id: 'amener', level: 'A2', zh: '带来', words: [
    { fr: 'amener', use: '带人来', example: 'Amène ton frère samedi !' },
    { fr: 'apporter', use: '带东西来', example: 'J’apporte le dessert.' }] },
  { id: 'emmener', level: 'A2', zh: '带走', words: [
    { fr: 'emmener', use: '带人走', example: 'Je t’emmène à la gare.' },
    { fr: 'emporter', use: '带东西走', example: 'Emporte un parapluie.' }] },
  { id: 'rentrer', level: 'A2', zh: '回', words: [
    { fr: 'rentrer', use: '回家、回到常住的地方', example: 'Je rentre à huit heures.' },
    { fr: 'retourner', use: '再去一次', example: 'Je veux retourner en Grèce.' },
    { fr: 'revenir', use: '回到说话人这里', example: 'Attends, je reviens !' }] },
  { id: 'partir', level: 'A2', zh: '离开', words: [
    { fr: 'partir', use: '动身，后面可以什么都不接', example: 'Le train part à midi.' },
    { fr: 'quitter', use: '离开某人某地，必须有宾语', example: 'Elle quitte Paris demain.' }] },
  { id: 'jour', level: 'A2', zh: '天', words: [
    { fr: 'jour', use: '数日子', example: 'Je reste trois jours.' },
    { fr: 'journée', use: '一整天的过程', example: 'J’ai travaillé toute la journée.' }] },
  { id: 'apprendre', level: 'A2', zh: '学', words: [
    { fr: 'apprendre', use: '学会一样东西；apprendre à qqn 是教', example: 'J’apprends le piano.' },
    { fr: 'étudier', use: '念书、深入研究', example: 'Elle étudie le droit.' }] },
  { id: 'chez', level: 'A2', zh: '在', words: [
    { fr: 'chez', use: '后接人：某人家、某人的店', example: 'Je vais chez le coiffeur.' },
    { fr: 'à', use: '后接地方', example: 'Je vais à la boulangerie.' }] },

  { id: 'rappeler', level: 'B1', zh: '记得', words: [
    { fr: 'se rappeler', use: '直接接宾语', example: 'Je me rappelle ce voyage.' },
    { fr: 'se souvenir de', use: '必须有 de', example: 'Je me souviens de ce voyage.' }] },
  { id: 'reussir', level: 'B1', zh: '通过考试', words: [
    { fr: 'passer un examen', use: '参加考试，没说过没过', example: 'Je passe un examen lundi.' },
    { fr: 'réussir un examen', use: '考过了', example: 'J’ai réussi mon examen !' }] },
  { id: 'manquer', level: 'B1', zh: '想念、错过', words: [
    { fr: 'manquer à qqn', use: '被想的人作主语', example: 'Tu me manques.' },
    { fr: 'manquer qqch', use: '错过', example: 'J’ai manqué le bus.' }] },
  { id: 'meilleur', level: 'B1', zh: '更好', words: [
    { fr: 'meilleur', use: 'bon 的比较级，修饰名词', example: 'C’est un meilleur choix.' },
    { fr: 'mieux', use: 'bien 的比较级，修饰动词', example: 'Je dors mieux ici.' }] },
  { id: 'parole', level: 'B1', zh: '话、词', words: [
    { fr: 'mot', use: '一个词，也指一句简短的话', example: 'Je cherche le mot juste.' },
    { fr: 'parole', use: '说出口的话；复数指歌词', example: 'Il a tenu parole.' }] },
  { id: 'assister', level: 'B1', zh: '参加', words: [
    { fr: 'assister à', use: '在场、旁观', example: 'J’ai assisté à la réunion.' },
    { fr: 'participer à', use: '亲自参与', example: 'J’ai participé au débat.' }] },
  { id: 'sensible', level: 'B1', zh: '形近的形容词', words: [
    { fr: 'sensible', use: '敏感的，不是英语的「明智」', example: 'Elle est sensible au bruit.' },
    { fr: 'raisonnable', use: '明智、合理的', example: 'C’est un prix raisonnable.' }] },

  { id: 'enfin', level: 'B2', zh: '最终', words: [
    { fr: 'enfin', use: '终于，带着等待', example: 'Te voilà enfin !' },
    { fr: 'finalement', use: '结果还是，和原先想的不同', example: 'Finalement, je suis resté.' }] },
  { id: 'eventuellement', level: 'B2', zh: '可能、最后', words: [
    { fr: 'éventuellement', use: '如果需要的话，不是英语的「最终」', example: 'On peut éventuellement décaler la réunion.' },
    { fr: 'forcément', use: '必然', example: 'Ce n’est pas forcément vrai.' }] },
  { id: 'en-fait', level: 'B2', zh: '事实上、目前', words: [
    { fr: 'en fait', use: '其实，纠正前面的印象', example: 'En fait, il avait raison.' },
    { fr: 'en effet', use: '确实，给前面的话补理由', example: 'Il est absent ; en effet, il est malade.' },
    { fr: 'actuellement', use: '目前，不是英语的「其实」', example: 'Elle vit actuellement à Lyon.' }] },
  { id: 'demander', level: 'B2', zh: '要求', words: [
    { fr: 'exiger', use: '强硬要求，从句用虚拟式', example: 'Il exige que tout soit prêt.' },
    { fr: 'réclamer', use: '要自己该得的', example: 'Ils réclament leur dû.' }] },
  { id: 'opportunite', level: 'B2', zh: '机会', words: [
    { fr: 'occasion', use: '做某事的时机', example: 'Je n’ai pas eu l’occasion de lui parler.' },
    { fr: 'chance', use: '运气、成功的可能', example: 'Tu as de la chance !' }] },
  { id: 'evidence', level: 'B2', zh: '证据', words: [
    { fr: 'preuve', use: '证据', example: 'Il n’y a aucune preuve.' },
    { fr: 'évidence', use: '明摆着的事，不是英语的「证据」', example: 'C’est une évidence.' }] },
]
