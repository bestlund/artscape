// List the OpenRouter providers that serve a model, and how they differ.
//
//   bun artscape/tools/providers.ts [model id] [--md]
//
// Default model: the one in artscape/agent/model.json. --md prints a Markdown
// table (for the docs). No key and no credit needed: it's a public endpoint.
//
// What the columns mean:
//   price in/out  USD per million tokens (input = the prompt, output = the answer and its thinking)
//   quant         how the weights are stored: bf16/fp8 = close to the original, fp4 = smaller and
//                 cheaper, can be a little worse; "unknown" = the provider doesn't say
//   up 1d / 30m   share of requests that worked in the last day / 30 minutes (OpenRouter's numbers)
//   seed          supports a fixed random seed (helps repeat a call)
//   json          supports response_format (JSON mode), which the brain uses
//   tier          flex/spot = cheaper capacity that can be slower or cut off

const modelArg = process.argv.slice(2).find(a => !a.startsWith('--'));
const md = process.argv.includes('--md');
const model = modelArg ?? JSON.parse(await Bun.file(`${import.meta.dir}/../agent/model.json`).text()).model;

const res = await fetch(`https://openrouter.ai/api/v1/models/${model}/endpoints`);
const body: any = await res.json();
const eps: any[] = body?.data?.endpoints ?? [];
if (!eps.length) {
    console.error(`No endpoints for ${model} (HTTP ${res.status})`);
    process.exit(1);
}

const rows = eps.map(e => {
    const p = e.supported_parameters ?? [];
    const tier = /\/(flex|spot|fast)\b/.exec(e.tag ?? '')?.[1] ?? '';
    return {
        provider: e.provider_name,
        tag: e.tag,
        quant: e.quantization ?? 'unknown',
        tier,
        inUsd: Number(e.pricing?.prompt ?? 0) * 1e6,
        outUsd: Number(e.pricing?.completion ?? 0) * 1e6,
        context: e.context_length,
        maxOut: e.max_completion_tokens,
        up1d: e.uptime_last_1d,
        up30m: e.uptime_last_30m,
        seed: p.includes('seed'),
        json: p.includes('response_format'),
        reasoning: p.includes('reasoning'),
    };
}).sort((a, b) => a.outUsd - b.outUsd || a.inUsd - b.inUsd);

const pct = (v: number | null | undefined) => v == null ? '–' : `${v.toFixed(v >= 99.95 ? 0 : 1)}%`;
const usd = (v: number) => v.toFixed(3);
// Cost of one typical decision: about 2,500 prompt tokens and 600 output tokens (thinking + answer).
const decision = (r: typeof rows[number]) => (2500 * r.inUsd + 600 * r.outUsd) / 1e6;

console.log(`${model}: ${rows.length} provider endpoints (${new Date().toISOString().slice(0, 16)} UTC)\n`);
if (md) {
    console.log('| Provider (tag to pin) | Quant | Tier | In $/M | Out $/M | ≈ $ per decision | Up 1 day | Up 30 min | Seed | JSON |');
    console.log('|---|---|---|---|---|---|---|---|---|---|');
    for (const r of rows) {
        console.log(`| ${r.provider} (\`${r.tag}\`) | ${r.quant} | ${r.tier || '–'} | ${usd(r.inUsd)} | ${usd(r.outUsd)} | ${decision(r).toFixed(5)} | ${pct(r.up1d)} | ${pct(r.up30m)} | ${r.seed ? 'yes' : 'no'} | ${r.json ? 'yes' : 'no'} |`);
    }
} else {
    console.log('provider tag                        quant    tier   in$/M  out$/M  $/decision  up1d    up30m  seed json');
    for (const r of rows) {
        console.log(`${r.tag.padEnd(35)} ${r.quant.padEnd(8)} ${(r.tier || '-').padEnd(6)} ${usd(r.inUsd).padStart(6)} ${usd(r.outUsd).padStart(7)}  ${decision(r).toFixed(5).padStart(9)}  ${pct(r.up1d).padStart(6)} ${pct(r.up30m).padStart(6)}  ${r.seed ? 'yes ' : 'no  '} ${r.json ? 'yes' : 'no'}`);
    }
}
