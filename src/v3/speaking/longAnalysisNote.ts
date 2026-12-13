/** How much of a long recording was analysed, and in how many pieces. */
export const longNote = (audioSeconds: number, segments: number) => `整场录音约 ${Math.max(1, Math.round(audioSeconds / 60))} 分钟${segments > 1 ? `，分 ${segments} 段分析后合并` : ''}；语速和停顿只按你这一侧的录音估计，考官说话的时间在录音里是静音。`
