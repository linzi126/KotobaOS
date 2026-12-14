// 可选的 AI 补全：只有用户点击「AI 补全」时，才把当前这条日语（和所选场景名）发送给 Anthropic。
// 密钥保存在本机浏览器里，不写入数据库或备份。没有密钥时应用的所有核心功能照常可用。
import { z } from 'zod'
import type { AiConfig } from './settings'

export const fillSchema = z.object({
  reading: z.string().describe('全文的平假名读音；没有汉字时为空字符串'),
  meaning: z.string().describe('简洁自然的中文意思，多个义项用「；」分隔'),
  kind: z.enum(['word', 'phrase', 'sentence']),
  example: z.string().describe('一句在该场景中自然使用这条表达的日语例句；输入本身是句子时为空字符串'),
  exampleMeaning: z.string().describe('例句的中文翻译'),
  note: z.string().describe('一两句中文用法提示：语气、礼貌程度、常见搭配或易错点'),
  scenes: z.array(z.string()).describe('从可选场景中挑选最常用到这条表达的 1–2 个，原样返回场景名；都不合适时返回空数组'),
})
export type AiFill = z.infer<typeof fillSchema>

const batchSchema = z.object({ items: z.array(z.object({ id: z.string(), meaning: z.string(), reading: z.string() })) })
export type AiBatchItem = z.infer<typeof batchSchema>['items'][number]

const system = '你是帮助在日本生活和工作的中文母语者整理日语表达的助手。回答准确、简洁，中文使用简体字。'

async function client(config: AiConfig) {
  if (!config.apiKey.trim()) throw new Error('请先在「设置 → AI 补全」里填写 Anthropic API Key。')
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  return new Anthropic({ apiKey: config.apiKey.trim(), dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 60_000 })
}

async function ask<T>(config: AiConfig, prompt: string, schema: z.ZodType<T>, maxTokens: number): Promise<T> {
  const anthropic = await client(config)
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const { betaZodOutputFormat } = await import('@anthropic-ai/sdk/helpers/beta/zod')
  try {
    const response = await anthropic.beta.messages.parse({
      model: config.model,
      max_tokens: maxTokens,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(schema) },
      system,
      messages: [{ role: 'user', content: prompt }],
    })
    if (response.stop_reason === 'refusal') throw new Error('AI 拒绝了这次请求，请手动填写。')
    if (response.stop_reason === 'max_tokens') throw new Error('AI 回答被截断，请减少一次处理的条数。')
    if (!response.parsed_output) throw new Error('AI 返回的内容无法识别，请重试或手动填写。')
    return response.parsed_output
  } catch (error) {
    // 账户没有余额时 API 返回 400，错误信息里带 credit balance。
    if (error instanceof Anthropic.BadRequestError && /credit balance|billing/i.test(error.message)) {
      throw new Error('Anthropic 账户余额不足：请到 console.anthropic.com 的 Billing 页面充值后再试。没有余额时也可以只用离线词典。')
    }
    if (error instanceof Anthropic.AuthenticationError) throw new Error('API Key 无效，请在设置中检查。')
    if (error instanceof Anthropic.PermissionDeniedError) throw new Error('这个 API Key 没有调用该模型的权限。')
    if (error instanceof Anthropic.NotFoundError) throw new Error('找不到模型「' + config.model + '」，请在设置中检查模型名称。')
    if (error instanceof Anthropic.RateLimitError) throw new Error('请求太频繁或额度不足，请稍后再试。')
    if (error instanceof Anthropic.APIConnectionError) throw new Error('无法连接 AI 服务，请检查网络。')
    if (error instanceof Anthropic.APIError) throw new Error('AI 服务出错（' + (error.status ?? '未知') + '），请稍后再试。')
    throw error
  }
}

/** chosen：用户已选的场景；options：可供 AI 挑选的全部场景名。 */
export function fillPrompt(text: string, chosen: string[], options: string[], context: string) {
  return [
    '请为下面这条日语表达补全学习卡片信息。',
    '日语：' + text,
    chosen.length ? '使用场景：' + chosen.join('、') : '',
    options.length ? '可选场景：' + options.join('、') : '',
    context ? '遇到时的原句：' + context : '',
    '如果给了原句，例句请直接使用原句。',
  ].filter(Boolean).join('\n')
}

export async function aiFill(config: AiConfig, text: string, chosen: string[], options: string[], context = '') {
  const result = await ask(config, fillPrompt(text, chosen, options, context), fillSchema, 2000)
  return { ...result, scenes: result.scenes.filter(name => options.includes(name)).slice(0, 2) }
}

/** 批量补中文意思（例如旧版迁移过来只有英文义项的词）。一次最多 20 条。 */
export async function aiBatchMeanings(config: AiConfig, items: { id: string; text: string; hint: string }[]) {
  if (items.length > 20) throw new Error('一次最多处理 20 条。')
  const prompt = '为下列日语表达给出简洁的中文意思和平假名读音（没有汉字时读音为空）。按原 id 返回。\n'
    + items.map(item => JSON.stringify({ id: item.id, text: item.text, hint: item.hint })).join('\n')
  const result = await ask(config, prompt, batchSchema, 6000)
  const ids = new Set(items.map(item => item.id))
  return result.items.filter(item => ids.has(item.id) && item.meaning.trim())
}
