/** For display only: the space French puts before « : ; ? ! » » and after « « » becomes one a line cannot break at,
    so no line starts on a punctuation mark; a rating (★, ●) stays with the name it follows. Every character keeps its place; what is stored or compared keeps its own text. */
export const frenchSpacing = (text: string) => text.replace(/ (?=[:;?!»★●])/gu, ' ').replace(/« /gu, '« ')
