/* Virelangues for 流利度: traditional French tongue-twisters (folk sayings, no author), each with the sounds
   it trains. One a day, the same all day; « 换一句 » moves on. */
export interface Virelangue { id: string; text: string; sounds: string; zh: string }

export const VIRELANGUES: Virelangue[] = [
  { id: 'chaussettes', text: 'Les chaussettes de l’archiduchesse sont-elles sèches, archi-sèches ?', sounds: '[ʃ] 和 [s]', zh: '大公夫人的袜子干了吗，干透了吗？' },
  { id: 'chasseur', text: 'Un chasseur sachant chasser doit savoir chasser sans son chien.', sounds: '[ʃ] 和 [s]', zh: '会打猎的猎人得会不带狗打猎。' },
  { id: 'tonton', text: 'Ton thé t’a-t-il ôté ta toux ?', sounds: '[t] 和元音', zh: '你的茶治好你的咳嗽了吗？' },
  { id: 'tortue', text: 'Tata, ta tarte tatin tenta Tonton ; Tonton tâta ta tarte tatin, Tata.', sounds: '[t] 和 [a]/[ɑ̃]/[ɔ̃]', zh: '姑姑，你的翻转苹果挞馋到了叔叔；叔叔摸了摸你的挞。' },
  { id: 'six-saucissons', text: 'Si six scies scient six cyprès, six cents scies scient six cents cyprès.', sounds: '[s] 和 [i]', zh: '六把锯锯六棵柏树，六百把锯就锯六百棵。' },
  { id: 'panier', text: 'Panier, piano, panier, piano, panier, piano.', sounds: '[p] 和 [j]', zh: '篮子，钢琴，篮子，钢琴。' },
  { id: 'grosse-cloche', text: 'La grosse cloche sonne.', sounds: '[gʁ] [kl] [ɔ]', zh: '大钟响了。' },
  { id: 'trois-tortues', text: 'Trois tortues trottaient sur un trottoir très étroit.', sounds: '[tʁ]', zh: '三只乌龟在一条很窄的人行道上小跑。' },
  { id: 'fruits', text: 'Fruits frais, fruits frits, fruits cuits, fruits crus.', sounds: '[fʁ] [kʁ] [ɥi]', zh: '鲜水果，炸水果，熟水果，生水果。' },
  { id: 'dinon', text: 'Dis-moi, gros gras grand grain d’orge, quand te dégrogragrandgraindorgeras-tu ?', sounds: '[gʁ] 和鼻元音', zh: '大麦粒啊，你什么时候才不再是又大又肥的大麦粒？' },
  { id: 'cinq-chiens', text: 'Cinq chiens chassent six chats.', sounds: '[s] [ʃ] 和 [ɛ̃]', zh: '五条狗追六只猫。' },
  { id: 'poules', text: 'Les poules couvent souvent au couvent.', sounds: '[u] 和 [ɑ̃]', zh: '母鸡常在修道院里孵蛋。' },
  { id: 'ver-vert', text: 'Le ver vert va vers le verre vert.', sounds: '[v] 和 [ɛʁ]', zh: '绿虫子朝绿杯子爬去。' },
  { id: 'kiki', text: 'Kiki était cocotte, et Koko concasseur de cacao.', sounds: '[k]', zh: 'Kiki 是位俏姑娘，Koko 是砸可可豆的。' },
  { id: 'natacha', text: 'Natacha n’attacha pas son chat Pacha qui s’échappa.', sounds: '[a] [ʃ] [p]', zh: '娜塔莎没拴住她的猫帕夏，它跑了。' },
  { id: 'seize-chaises', text: 'Seize chaises sèchent.', sounds: '[s] [ʃ] [ɛ]', zh: '十六把椅子在晾干。' },
  { id: 'pruneau', text: 'Pruneau cuit, pruneau cru, pruneau cuit, pruneau cru.', sounds: '[y] [ɥi] [kʁ]', zh: '熟李子干，生李子干。' },
  { id: 'bonbon', text: 'Bonjour madame la marchande de bonbons, vos bonbons sont-ils bons ?', sounds: '[ɔ̃] 和 [b]', zh: '糖果店的太太您好，您的糖好吃吗？' },
  { id: 'rat', text: 'Rat vit rôt, rôt tenta rat, rat mit patte à rôt, rôt brûla patte à rat.', sounds: '[ʁ] 和 [a]/[o]', zh: '老鼠看见烤肉，烤肉馋到老鼠，老鼠伸爪，烤肉烫了它的爪。' },
  { id: 'sachez', text: 'Je veux et j’exige d’exquises excuses.', sounds: '[ɛks] 和 [ʒ]', zh: '我要，而且我要求一个漂亮的道歉。' },
  { id: 'lulu', text: 'Lulu lit la lettre lue à Lili et Lola alla à Lille où Lala lie le lilas.', sounds: '[l] 和 [i]/[y]', zh: 'Lulu 读念给 Lili 的信，Lola 去了里尔，Lala 在那儿扎丁香。' },
]

/** The day's virelangue; `skip` moves on from it (« 换一句 »). */
export function virelangueOf(day: string, skip = 0): Virelangue {
  const number = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000)
  const at = ((Number.isFinite(number) ? number : 0) + skip) % VIRELANGUES.length
  return VIRELANGUES[(at + VIRELANGUES.length) % VIRELANGUES.length]
}
