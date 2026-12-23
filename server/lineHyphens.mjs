// A hyphen at the end of a printed line is either a break the typesetter added (« tra-\nvail ») or
// part of the word (« peut-\nêtre », « sous-\ntitres »). PDF text and OCR only give us the lines, so
// we decide by rule; nothing here asks a model.
//
// The hyphen stays when:
//  1. the next line starts with a capital, a digit or anything but a lower-case letter
//     (« Jean-\nLuc », « XXe-\n2 »): a typesetter never breaks a word before a capital;
//  2. the word before ends on a small word of a compound (« c'est-à-\ndire », « arc-en-\nciel »);
//  3. the next line is a particle or pronoun joined by a hyphen (« dit-\nil », « peut-\nêtre »,
//     « au-\ndelà »); the short ones that also end plain words (« ci », « ce », « le », « tu »…) only
//     after the words they go with (« celui-\nci » but « mer-\nci », « est-\nce » but « for-\nce »);
//  4. the piece before is a word that French writes with a hyphen after it and that is not the start
//     of a common unhyphenated word (« après-\nmidi », « grand-\nmère », « demi-\nheure »);
//  5. the joined form is a compound in the list below (« hors-\nchamp », « week-\nend »).
// Otherwise it was a line break and the halves are joined without it.
//
// Prefixes such as « contre », « sous », « porte » or « non » are not in rule 4 on purpose: they start
// plain words too (« contrecarrer », « soustraire », « portefeuille », « nonchalant »), so only the
// compounds of rule 5 keep them. A rare compound outside the list loses its hyphen, as it did before.

// Words that follow a hyphen and are never the tail of a broken word on their own.
const AFTER = new Set(['là', 'même', 'mêmes', 'être', 'dessus', 'dessous', 'delà', 'dedans', 'devant', 'derrière',
  't', 'il', 'ils', 'elle', 'elles', 'je', 'moi', 'toi', 'lui', 'nous', 'vous', 'y'])
// Short pronouns that also end plain words (« mer-ci », « for-ce », « bel-le », « vê-tu »): kept only after
// the words they actually go with.
const AFTER_WHEN = new Map([
  ['ci', (head) => !/^(?:mer|ce|voi|sou|adou|éclair|endur|far|raccour|obscur|dur)$/u.test(head)],
  ['ce', (head) => /^(?:est|sont|était|étaient|fut|sera|serait|seront)$/u.test(head)],
  ['on', (head) => /[td]$/u.test(head)],
  ['tu', (head) => /[sx]$/u.test(head)],
  ['le', (head, next) => /[sz]$/u.test(head) || next === '-'],
  ['la', (head, next) => /[sz]$/u.test(head) || next === '-'],
  ['les', (head, next) => /[sz]$/u.test(head) || next === '-'],
  ['en', (head, next) => /[sz]$/u.test(head) || next === '-'],
  ['leur', (head, next) => /[sz]$/u.test(head) || next === '-'],
  ['leurs', (head, next) => /[sz]$/u.test(head) || next === '-'],
])
const BEFORE = new Set([
  'après', 'arc', 'arrière', 'au', 'avant', 'beau', 'belle', 'demi', 'ex', 'grand', 'grande', 'grands', 'grandes',
  'mi', 'peut', 'quasi', 'semi', 'soi', 'vice', 'vis', 'week', 'chef', 'chefs',
])
// Plain words that start like those.
const PLAIN = /^(?:au-(?:t|j|s|d[ai]|cun|g|m|x|r[ao])|beau-(?:coup|té|ceron)|quasi-ment|soi-(?:rée|gn|xant|f)|ex-(?:tra[^nv]|travag|trê|tas|tinct|tirp|hib|hum|clam|cur|centri|pli|plo|pos|por|péri|prim|press|patri|cep|c[eè]s|cit|clu|cus|té[^l]|ten|pan|puls)|mi-(?:n|r|s[eè]|ss|li|gr|cr|x)|vis-(?:i|que)|semi-n|week-l|grand-(?:eur|ir|i))/u
const ENDINGS = /^(?:teur|trice|tion|sion|ment|taire|naire|nel|nelle|que|tique|sateur)s?$/u
// The small words inside a compound: « c'est-à-dire », « arc-en-ciel », « Knokke-le-Zoute ».
const LINKS = new Set(['pour', 'of', 'à', 'a', 'au', 'aux', 'en', 'de', 'du', 'des', 'la', 'le', 'les', 'lès', 'sur', 'sous', 'et', 'ou', 'un', 'd', 'l', 't', 'ci', 'là', 'ce', 'que', 'qu', 'je', 'y', 'par', 'pas', 'sans', 'non', 'mi', 'une',
  'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'quatre', 'cent', 'faut', 'rien', 'nuit', 'made', 'réalisateur'])
const COMPOUNDS = new Set([
  'petit-fils', 'père-fils', 'mère-fille', 'père-fille', 'mère-fils', 'fils-père', 'post-brexit', 'body-horror',
  'quatre-vingt', 'arc-boutant', 'avant-garde', 'avant-première', 'bande-annonce', 'chassé-croisé', 'contre-champ', 'contre-chant',
  'contre-jour', 'contre-plongée', 'contre-pied', 'contre-attaque', 'court-métrage', 'garde-fou', 'hors-champ',
  'hors-jeu', 'hors-série', 'long-métrage', 'moyen-métrage', 'non-lieu', 'non-dit', 'plan-séquence',
  'porte-parole', 'porte-monnaie', 'rendez-vous', 'science-fiction', 'sous-sol', 'sous-titre', 'sous-titré',
  'sous-titrée', 'sous-titrage', 'sous-entendu', 'sous-genre', 'va-et-vient', 'faux-semblant', 'tête-à-tête',
  'voix-off', 'vis-à-vis', 'auto-stop', 'savoir-faire', 'laissez-passer', 'plate-bande', 'chez-soi', 'espace-temps', 'banc-titre', 'beau-art', 'homme-araignée', 'femme-enfant', 'homme-enfant', 'sex-symbol',
  // Pairs read on the pages of the magazines at the end of a line.
  'fouille-merde', 'nouveau-né', 'station-service', 'cité-usine', 'film-culte', 'sang-froid', 'couvre-feu', 'making-of', 'cinéma-vérité',
  'album-hommage', 'roman-photo', 'en-dehors', 'sous-texte', 'sous-classe', 'sous-prolétariat', 'sous-estimer', 'sous-exposition',
  'sous-dimensionnement', 'idée-force', 'faire-valoir', 'sport-spectacle', 'court-circuit', 'mini-épisode', 'sud-coréen', 'nord-coréen',
  'qui-vive', 'deux-guerre', 'messieurs-dame', 'clair-obscur', 'réaliste-comique', 'porte-bouche', 'porte-filtre', 'porte-bonheur',
  'image-action', 'teen-fantôme', 'œil-animal', 'non-emploi', 'non-manichéisme', 'non-professionnel', 'spectateur-auteur', 'douce-amère',
  'star-system', 'toute-puissance', 'centre-gauche', 'centre-ville', 'film-essai', 'film-fétiche', 'portrait-limite', 'fleuriste-criminel',
  'contre-allée', 'contre-culturel', 'contre-nature', 'talk-show', 'stand-up', 'fast-food', 'libre-arbitre', 'cinéaste-ethnologue',
  'plan-tableau', 'plans-tableaux', 'science-fictionnel', 'grand-guignolisent', 'séquence-sketch', 'franc-parler', 'amitié-amoureuse',
  'amour-répétition', 'petit-frère', 'effet-bœuf', 'tout-venant', 'prénom-substantif', 'événement-jalon', 'pied-bot', 'pied-de',
  'projection-performance', 'table-ronde', 'clause-type', 'convention-cadre', 'kung-fu', 'vivre-ensemble', 'regard-caméra', 'rouge-orange',
  'black-blanc', 'homme-orchestre', 'souffre-douleur', 'compositeur-interprète', 'mal-aimable', 'vrai-faux', 'vraie-fausse', 'enfant-cinéaste',
  'montage-collage', 'fascination-possession', 'social-démocratie', 'assistant-réalisateur', 'acteur-chanteur', 'aller-retour', 'nu-pied',
  'novembre-décembre', 'national-réactionnaire', 'klaxon-éclat', 'blanche-blanche', 'outre-tombe', 'dix-sept', 'dix-huit', 'dix-neuf',
  'new-yorkais', 'bar-mitsvah', 'bat-mitsvah', 'anti-industriel', 'anti-industrielle', 'body-perturbant', 'stand-upper',  'thématico-chronologique', 'new-yorkaise', 'new-yorkaises', 'compte-rendu', 'bien-nommé', 'homme-vertige', 'coming-of-age', 'chasseurs-cueilleurs', 'film-dossier', 'champs-contrechamps', 'non-professionnelle', 'non-professionnelles', 'post-ironie', 'stand-uppers', 'lampe-torche', 'modèle-photographe', 'courses-poursuites', 'petits-enfants', 'petite-fille', 'petites-filles', 'parisiano-parisienne', 'à-plats', 'à-plat', 'sage-femme', 'cow-boy', 'cow-boys', 'animal-miroir', 'états-uniens', 'auto-remake', 'auto-justice', 'train-fantôme', 'non-professionnels', 'anti-théâtre', 'laissés-pour-compte', 'quarante-trois', 'vingt-cinq', 'champ-contrechamp', 'performance-projection', 'spectateur-visiteur', 'faux-nez', 'kink-positive', 'plan-caveau', 'sous-tend', 'sous-entendu', 'lumière-plusieurs',
  'assistante-opératrice', 'film-restaurant', 'orang-outan', 'acteur-répondeur', 'godard-personnage', 'film-enquête', 'homme-centaure', 'maître-espion', 'mot-valise', 'cinéaste-sculpteur', 'linceul-caméra', 'image-temps', 'image-mouvement', 'course-poursuite', 'cinéaste-orchestre', 'acteur-musicien', 'ici-bas', 'tout-nucléaire', 'trop-plein', 'bizarre-drôle', 'non-rempli', 'non-remplie', 'cinéaste-monteur', 'opéra-rock', 'allée-venue', 'tout-puissant', 'femme-serpent', 'femmes-serpent', 'coton-tige', 'gratte-ciel', 'tourné-monté', 'quelques-uns', 'quelques-unes', 'carte-postale', 'maison-église', 'partante-revenante', 'court-circuiter', 'plan-chromo', 'ibéro-américain', 'ibéro-américaine', 'sud-africain', 'sud-africaine', 'décembre-janvier', 'militaro-industriel', 'scénariste-réalisateur', 'question-réponse', 'emporte-pièce', 'porte-drapeau', 'cocotte-minute', 'non-coïncidence', 'crypto-gay', 'cinéaste-narrateur', 'événement-choc', 'anglo-saxonne', 'bas-relief', 'remue-ménage', 'garde-chasse', 'auteur-acteur', 'gris-vert', 'bande-son', 'contre-programmation', 'contre-histoire', 'contre-espionnage', 'contre-culture', 'contre-société', 'sous-commandant', 'sous-payé', 'sous-marin', 'sous-marine', 'sous-estimé', 'sous-estimée', 'sous-représenté', 'sous-représentée', 'sous-éduqué', 'sous-éduquée', 'ciné-tract', 'ciné-tourisme', 'show-business', 'short-com', 'écolo-social', 'land-art', 'pop-star',
  'tard-venu', 'sans-grade', 'sans-abri', 'sans-papier', 'merry-go', 'qu’en-dira-t-on',
])

const WORD_BEFORE = /[\p{L}\p{M}'’-]*\p{L}$/u
const WORD_AFTER = /^\p{L}[\p{L}\p{M}]*/u

function bare(word) {
  return word.toLowerCase().replace(/^.*['’-]/u, '')
}
function singular(word) {
  return word.replace(/(?<=\p{L}{3})[sx]$/u, '')
}

/** Whether the hyphen ending `before` belongs to the word rather than to the line break. */
export function keepsLineHyphen(before, after) {
  const head = before.replace(/\s*-$/u, '').match(WORD_BEFORE)?.[0] ?? ''
  const rest = after.trimStart()
  const tail = rest.match(WORD_AFTER)?.[0] ?? ''
  if (!head || !tail || !/^\p{Ll}/u.test(tail)) return true
  const part = head.slice(head.lastIndexOf('-') + 1).toLowerCase()
  // « c'est-\nà-dire », « bouche-\nà-oreille »: broken at the first hyphen of two.
  if (/^(?:à|au|aux|sans|sur|sous|of|de|en|et)$/u.test(tail) && rest.charAt(tail.length) === '-') return true
  // The second half of a compound may itself be broken: « mi-scep-\ntique », « par-des-\nsus ».
  if (head.includes('-') && ((LINKS.has(part) && tail !== 'sus' && (tail === 'que' || !ENDINGS.test(tail))) || (rest.charAt(tail.length) === '-' && !ENDINGS.test(tail)) || head.split('-').length > 3)) return true
  // « latino-américain », « franco-belge »: a first half that is no beginning of a plain word.
  if (/^(?:latino|franco|anglo|hispano|italo|afro|austro|germano|judéo|gréco|sino|russo)$/iu.test(bare(head)) && !/^(?:phon|phil|phob|log)/iu.test(tail)) return true
  if (/^(?:vingt|trente|quarante|cinquante|soixante|quatre)$/iu.test(bare(head)) && /^(?:et|une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt)s?$|^huitard/u.test(tail)) return true
  if (/^(?:israélo|sentimentalo|patriarco|psychologico|écologico|gothico|fascisto|matérialisto|politico|tragico|rohméro|coeno)$/iu.test(bare(head))) return true
  if (/^pseudo$/iu.test(bare(head)) && !/^(?:nym|pod)/u.test(tail)) return true
  const first = bare(head)
  const second = tail.toLowerCase()
  if (AFTER.has(second) || (BEFORE.has(first) && !PLAIN.test(`${first}-${second}`))) return true
  if (AFTER_WHEN.get(second)?.(first, rest.charAt(tail.length))) return true
  return COMPOUNDS.has(`${first}-${second}`) || COMPOUNDS.has(`${singular(first)}-${singular(second)}`) || COMPOUNDS.has(`${first}-${singular(second)}`)
}

/** Joins two printed lines, dealing with a hyphen at the end of the first one. */
export function joinPrintedLines(before, after) {
  if (!before) return after
  if (!after) return before
  if (!/\p{L}-$/u.test(before) || !/^\p{L}/u.test(after)) return `${before} ${after}`
  return keepsLineHyphen(before, after) ? `${before}${after}` : `${before.slice(0, -1)}${after}`
}

/** The same for a block of text whose lines are still separated by newlines. */
export function joinHyphenatedLines(text) {
  return text.replace(/(?<=\p{L})[ \t]*-[ \t]*\n[ \t]*(?=\p{L})/gu, (match, offset, whole) => {
    const before = `${whole.slice(Math.max(0, offset - 80), offset)}-`
    const after = whole.slice(offset + match.length, offset + match.length + 80)
    // In an address every hyphen is printed on purpose.
    if (/(?:https?:|www\.)\S*$/u.test(before)) return '-'
    return keepsLineHyphen(before, after) ? '-' : ''
  })
}
