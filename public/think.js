// 会社の違うAIに別々に考えさせ、食い違いを突き合わせる
import { get } from './api.js';
import { generate } from './agent.js';
const FAMILIES = [
  ['@cf/openai/gpt-oss-120b', 'openai/gpt-oss-120b'], ['qwen/qwen3.8-27b', '@cf/qwen/qwen3.8-27b'], ['gemini-3.5-flash-lite'], ['z-ai/glm-5.3:free', '@cf/zai-org/glm-4.7-flash'],
  ['nvidia/nemotron-3-ultra-550b-a55b:free'], ['@cf/mistralai/mistral-small-3.1-24b-instruct'], ['@cf/google/gemma-4-26b-a4b-it'], ['@cf/meta/llama-4-scout-17b-16e-instruct'],
];
// 同じ問いでも、入り口を変えると別の可能性に気づきやすい。結論の向きは指定しない
const ANGLES = ['まず自分の考えを一から組み立てる', '最初に浮かぶ答えが違っていたとしたら、実際には何が起きているのかから考える', '見落とされやすい事実、立場、原因から考える', 'その場にいる人の目線で、何が起き、次に何が起きるかを具体的に追って考える'];

/** 使えるAIを、会社ごとに1つずつ並べる。 */
export const pickPanel = models => { const ids = new Set(models.map(m => m.id)); return FAMILIES.map(f => f.find(id => ids.has(id))).filter(Boolean); };

export async function thinkTogether({ question, context }, { signal, hooks }) {
  const queue = pickPanel(await get('models')), spare = queue.includes('gemini-3.5-flash-lite') ? 'gemini-3.5-flash-lite' : null, ask = `# 考えること\n${question}${context ? `\n\n# 分かっていること\n${context}` : ''}`;
  let end = Date.now() + 30000; // 遅いAIに全体が引きずられないよう、全員まとめて30秒で切り上げる
  const again = i => { end = Date.now() + 20000; return run(i); };
  const run = async (i) => {
    for (let model; (model = queue.shift());) {
      let text = '', think = ''; hooks.panel?.(i, model);
      const limit = AbortSignal.timeout(Math.max(8000, end - Date.now()));
      try {
        await generate({ only: model, think: 'medium', messages: [{ role: 'user', content: `${ask}\n\n# 頼みたいこと\n「考えること」への自分の答えを、500字以内の日本語で書いてください。考える順番: ${ANGLES[i]}。\n- 問いの中身だけを書く。答える側(あなた自身)のことや、この頼み方のことは書かない\n- 結論だけでなく、そう考える筋道を書く\n- 事実と推測を分ける。正解が1つに決まらない問いなら、決めつけず、有力な見方とその理由を書く\n- 最後に、自分の考えで一番弱い所と、何が分かれば考えが変わるかを1文ずつ書く` }] },
          { signal: signal ? AbortSignal.any([signal, limit]) : limit, onText: s => { text += s; hooks.panelText?.(i, s); }, onThink: s => { think += s; hooks.panelThink?.(i, s); } });
      } catch (e) { if (e.name === 'AbortError' && signal?.aborted) throw e; if (text.length < 120) { if (Date.now() > end - 10000) return null; continue; } }
      return { model, think: think.slice(-2500), text: text.trim() };
    }
    return null;
  };
  const found = await Promise.all([0, 1, 2, 3].map(run));
  // ほかの会社の枠が切れているときは、残ったAIに別の入り口から考え直させて、最低3つの考えをそろえる
  if (spare) { const need = found.map((p, i) => (p?.text ? -1 : i)).filter(i => i >= 0).slice(0, Math.max(0, 3 - found.filter(p => p?.text).length)); for (const [k, v] of (await Promise.all(need.map(async i => { queue.push(spare); return [i, await again(i)]; })))) found[k] = v; }
  const panel = found.filter(p => p?.text);
  if (panel.length < 2) return { text: 'エラー: ほかのAIから返事が得られませんでした。自分で複数の可能性を考えてください。', panel };
  hooks.phase?.('食い違いを突き合わせています');
  const all = panel.map((p, i) => `## 考え${i + 1}(${p.model.split('/').at(-1)})\n${p.text}`).join('\n\n');
  const diff = await generate({ light: true, think: 'medium', messages: [{ role: 'user', content: `${ask}\n\n# 別々に出た考え\n${all}\n\n# 頼みたいこと\n多数決はせず、中身を比べて、前置きなしで、全体で500字以内の箇条書きにしてください。\n- 一致している点(ただし、同じ思い込みによる一致でないか)\n- 分かれた点と、どちらの筋道がなぜ強いか\n- 誰も触れていない見方\n- 確かめれば決着がつくこと` }] }, { signal }).then(r => r.text).catch(e => { if (signal?.aborted) throw e; return ''; });
  return { panel, diff, text: `${all}\n\n# 突き合わせ\n${diff || '(できませんでした)'}\n\n# 使い方\nこれは材料です。多数決で選ばず、分かれた点は道具で確かめられるなら確かめ、自分で考え直して答えてください。何人に聞いたかなどの経過は、尋ねられない限り書かないでください。` };
}
