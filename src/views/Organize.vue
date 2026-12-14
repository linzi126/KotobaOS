<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { db } from '../data/db'
import { confirmCandidates, draft, kinds, matchKnowledge, normalized, taxonomy, type Candidate } from '../data/organize'
import { makePrompt, parseCandidates } from '../data/ai'
import { lookupDictionary, segmentJapanese, type DictionaryEntry } from '../data/dictionary'
import { dictionaryCandidate } from '../data/quick-prepare'
import { analyzeJapanese } from '../data/morphology'
import { failPreparation, loadPreparation, savePreparation, startPreparation } from '../data/inbox-draft'
import { listTags } from '../data/tags'
import { tagDimensions } from '../data/taxonomy'
import type { Inbox } from '../data/model'

const route = useRoute()
const router = useRouter()
const quick = computed(() => route.query.quick === '1')
const entry = ref<Inbox>()
const loading = ref(true)
type DraftRow = { candidate: Candidate; selected: boolean; mergeId: string; matches: Awaited<ReturnType<typeof matchKnowledge>>; dictionary: DictionaryEntry[]; dictionaryMessage: string; surface?: string }
const rows = ref<DraftRow[]>([])
const input = ref('')
const busy = ref(false)
const message = ref('')
const provenance = ref<'local' | 'ai'>('local')
const availableTags = ref(taxonomy)
const ai = ref(false)
const lookupVersions = new WeakMap<DraftRow, number>()

async function lookup(row: DraftRow) {
  row.mergeId = ''
  row.dictionary = []
  row.dictionaryMessage = ''
  const expression = row.candidate.expression
  await refreshMatches(row)
  if (row.candidate.kind === 'context' || row.candidate.kind === 'grammar') return
  try {
    const dictionary = await lookupDictionary(expression)
    if (row.candidate.expression === expression) row.dictionary = dictionary
  } catch {
    if (row.candidate.expression === expression) row.dictionaryMessage = '无法读取离线词典，可继续手动整理。'
  }
}

async function refreshMatches(row: DraftRow) {
  const version = (lookupVersions.get(row) || 0) + 1
  lookupVersions.set(row, version)
  const snapshot = JSON.parse(JSON.stringify(row.candidate)) as Candidate
  try {
    const matches = await matchKnowledge(snapshot)
    if (lookupVersions.get(row) !== version) return
    row.matches = matches
    if (!matches.some(match => match.item.id === row.mergeId && match.mergeable)) row.mergeId = ''
  } catch { row.dictionaryMessage = '无法完成重复检查，请重试。' }
}

function useDictionary(row: DraftRow, entry: DictionaryEntry) {
  if (row.candidate.kana !== entry[1]) row.mergeId = ''
  row.candidate = dictionaryCandidate({ ...row.candidate, kana: entry[1] }, entry)
  void refreshMatches(row)
}

async function setRows(candidates: Candidate[], surfaces: (string | undefined)[] = []) {
  const names = new Map(availableTags.value.flatMap(tag => [tag.label, ...tag.aliases].map(label => [normalized(label), tag.label])))
  rows.value = candidates.map((candidate, index) => ({ candidate: {
    ...candidate, tags: [...new Set(candidate.tags.map(label => names.get(normalized(label)) || label))],
  }, surface: surfaces[index], selected: true, mergeId: '', matches: [], dictionary: [], dictionaryMessage: '' }))
  await Promise.all(rows.value.map(lookup))
}

watch(() => route.params.id, async id => {
  loading.value = true
  message.value = ''
  provenance.value = 'local'
  try {
    availableTags.value = await listTags()
    entry.value = await db.inbox.get(String(id))
    if (entry.value && entry.value.status !== 'filed') {
      const { raw, id, source } = entry.value
      const saved = await loadPreparation(id)
      if (saved) {
        provenance.value = saved.provenance
        await setRows(saved.rows.map(row => row.candidate), saved.rows.map(row => row.surface))
        rows.value.forEach((row, index) => {
          row.selected = saved.rows[index].selected
          const merge = saved.rows[index].mergeId
          if (row.matches.some(match => match.item.id === merge && match.mergeable)) row.mergeId = merge
        })
        if (!quick.value) message.value = '已恢复候选草稿。'
      } else await setRows([draft(raw, id, source)])
    }
  } catch { message.value = '无法读取原文。' }
  finally { loading.value = false }
}, { immediate: true })

async function preserve() {
  if (!entry.value || busy.value) return
  busy.value = true
  try {
    const { id } = entry.value
    await savePreparation(id, {
      provenance: provenance.value,
      rows: rows.value.map(({ candidate, selected, mergeId, surface }) => ({ candidate, selected, mergeId, surface })),
    })
    message.value = '已保存候选草稿。'
  } catch (error) { message.value = error instanceof Error ? error.message : '草稿保存失败。' }
  finally { busy.value = false }
}

async function split() {
  if (!entry.value) return
  const { raw, id, source } = entry.value
  provenance.value = 'local'
  message.value = ''
  try { await setRows(raw.split(/\r?\n/).filter(line => line.trim()).map(line => draft(line, id, source))) }
  catch { message.value = '无法完成重复检查，请重试。' }
}

async function segment() {
  if (!entry.value) return
  const { raw, id, source } = entry.value
  const words = segmentJapanese(raw)
  if (!words.length) {
    message.value = '此浏览器无法分词，或原文没有可分出的日语词。'
    return
  }
  busy.value = true
  provenance.value = 'local'
  message.value = ''
  try { await setRows(words.map(word => draft(word, id, source))) }
  catch { message.value = '无法完成分词候选，请重试。' }
  finally { busy.value = false }
}

async function analyze() {
  if (!entry.value || busy.value) return
  const { raw, id, source } = entry.value
  busy.value = true
  message.value = '正在加载本地形态词典并分析原文…'
  let token: string | undefined
  try {
    token = await startPreparation(id)
    const results = await analyzeJapanese(raw)
    if (entry.value?.id !== id || !results.length) {
      await failPreparation(id, token)
      if (entry.value?.id === id) message.value = '没有找到可用的实词候选。'
      return
    }
    const candidates = results.map(result => ({
      ...draft(result.lemma, id, source), kana: result.kana || null,
    }))
    const surfaces = results.map(result => result.surface)
    await savePreparation(id, {
      provenance: 'local',
      rows: candidates.map((candidate, index) => ({ candidate, surface: surfaces[index], selected: true, mergeId: '' })),
    }, db, token)
    if (entry.value?.id !== id) return
    provenance.value = 'local'
    await setRows(candidates, surfaces)
    message.value = '已生成原形候选，请核对读音和词义后入库。'
  } catch (error) {
    if (token) await failPreparation(id, token).catch(() => undefined)
    if (entry.value?.id === id) message.value = error instanceof Error ? error.message : '形态分析失败，可继续使用基础分词。'
  } finally { busy.value = false }
}

async function importAI() {
  if (!entry.value) return
  try {
    const candidates = parseCandidates(input.value, entry.value.id)
    await setRows(candidates)
    provenance.value = 'ai'
    message.value = '已载入候选，请检查读音、释义和标签后确认。'
  } catch (error) { message.value = error instanceof Error ? error.message : '候选无效。' }
}

async function save() {
  if (!entry.value || busy.value) return
  busy.value = true
  message.value = ''
  try {
    const id = entry.value.id
    await confirmCandidates(id, rows.value.filter(row => row.selected), provenance.value)
    if (route.params.id === id) await router.push('/library')
  } catch (error) { message.value = error instanceof Error ? error.message : '入库失败，原文已保留。' }
  finally { busy.value = false }
}
</script>

<template>
  <div class="page-heading"><h1>{{ quick ? '确认整理结果' : '整理原文' }}</h1><RouterLink to="/inbox">返回收件箱</RouterLink></div>
  <p v-if="loading">读取中…</p>
  <p v-else-if="!entry">找不到这条原文。</p>
  <template v-else>
    <details class="panel" :open="!quick || entry.status === 'filed'">
      <summary>已保存的原文与整理工具</summary>
      <h2>已保存的原文</h2>
      <p lang="ja" class="raw-text">{{ entry.raw }}</p>
      <p v-if="entry.source" class="muted">{{ entry.source }}</p>
      <p v-if="entry.status === 'filed'">这条原文已入库。<RouterLink to="/library">查看知识库</RouterLink></p>
      <template v-else>
        <button type="button" class="secondary" :disabled="busy" @click="split">按行提取候选</button>
        <button type="button" class="secondary" :disabled="busy" @click="segment">日语分词</button>
        <button type="button" class="secondary" :disabled="busy" @click="analyze">原形分析</button>
        <p class="muted">首次原形分析需加载约 17 MB 词典。<a href="./morphology/0.1.2/NOTICE.md" target="_blank" rel="noopener">词典许可</a></p>
        <details class="workflow" @toggle="ai = ($event.target as HTMLDetailsElement).open">
          <summary>用 AI 补全（手动复制）</summary>
          <p class="muted">以下提示包含原文。只在你确认内容可以外发时，复制到你选择的服务。</p>
          <label for="organize-prompt">整理提示</label>
          <textarea id="organize-prompt" :value="ai ? makePrompt(entry) : ''" rows="5" readonly></textarea>
          <label for="organize-json">候选 JSON</label>
          <textarea id="organize-json" v-model="input" rows="4" spellcheck="false"></textarea>
          <button type="button" :disabled="busy || !input.trim()" @click="importAI">验证并预览</button>
        </details>
      </template>
    </details>
    <form v-if="entry.status !== 'filed'" @submit.prevent="save">
      <fieldset :disabled="busy">
        <legend>候选知识</legend>
        <section v-if="quick" class="panel workflow">
          <h2>{{ rows.length }} 条待确认</h2>
          <p class="muted">离线词典提供假名和英语释义。核对下方结果即可确认，空白字段可留空。</p>
          <p v-if="route.query.dictionary === 'unavailable'" class="muted">词典暂不可用，原文和基础候选已保留。</p>
          <button type="submit" :disabled="busy || !rows.some(row => row.selected)">确认所选候选入库</button>
        </section>
        <section v-for="(row, index) in rows" :key="index" class="panel candidate">
          <label class="check">
            <input v-model="row.selected" type="checkbox">
            <span v-if="quick" lang="ja">{{ row.candidate.expression }}</span>
            <template v-else>收录候选 {{ index + 1 }}</template>
          </label>
          <p v-if="quick" class="muted">
            <span v-if="row.candidate.kana" lang="ja">{{ row.candidate.kana }} · </span>
            {{ row.candidate.meanings[0]?.zh || row.candidate.meanings[0]?.ja || row.candidate.meanings[0]?.en || '释义待补充' }}
          </p>
          <component :is="quick ? 'details' : 'div'" :open="quick && row.dictionary.length > 1 ? true : undefined">
            <summary v-if="quick">核对或修改</summary>
          <label :for="'expression-' + index">日语表达</label>
          <input :id="'expression-' + index" v-model="row.candidate.expression" lang="ja" @change="lookup(row)">
          <p v-if="row.surface && row.surface !== row.candidate.expression" class="muted">原文形式：<span lang="ja">{{ row.surface }}</span></p>
          <div class="form-grid">
            <label>知识类型<select v-model="row.candidate.kind" @change="refreshMatches(row)"><option v-for="(label, key) in kinds" :key="key" :value="key">{{ label }}</option></select></label>
            <label>假名<input v-model="row.candidate.kana" lang="ja" @change="refreshMatches(row)"></label>
          </div>
          <section v-if="row.dictionary.length && !(quick && row.dictionary.length === 1 && row.candidate.meanings.some(meaning => meaning.dictionaryId === row.dictionary[0][0]))" class="workflow">
            <h3>JMdict 候选</h3>
            <p class="muted">英语义项。请根据上下文选择读音和对应词义。</p>
            <ul>
              <li v-for="(item, n) in row.dictionary" :key="n">
                <span lang="ja">{{ item[1] }}</span> · <span lang="en">{{ item[2].join('；') }}</span>
                <button type="button" class="secondary" @click="useDictionary(row, item)">采用该词条</button>
              </li>
            </ul>
            <a href="./dictionary/NOTICE.txt" target="_blank" rel="noopener">JMdict 来源与许可</a>
          </section>
          <p v-if="row.dictionaryMessage" class="muted">{{ row.dictionaryMessage }}</p>
          <p v-else-if="quick && !row.dictionary.length && !row.candidate.meanings.length && row.candidate.kind === 'word'"
            class="muted">词典未找到可带入的释义，可先收录原词。</p>
          <div v-for="(meaning, meaningIndex) in row.candidate.meanings" :key="meaningIndex" class="form-grid">
            <label>中文释义<input v-model="meaning.zh" @change="refreshMatches(row)"></label>
            <label>日语释义<input v-model="meaning.ja" lang="ja" @change="refreshMatches(row)"></label>
            <label>词义备注<input v-model="meaning.qualifier"></label>
            <label v-if="meaning.en !== undefined">英语释义<input v-model="meaning.en" lang="en"></label>
          </div>
          <button class="secondary" type="button" @click="row.candidate.meanings.push({ zh: '', ja: '', qualifier: '' })">添加释义</button>
          <fieldset class="tag-picker">
            <legend>多维标签</legend>
            <details v-for="(name, dimension) in tagDimensions" :key="dimension">
              <summary>{{ name }}</summary>
              <label v-for="tag in availableTags.filter(value => value.dimension === dimension)" :key="tag.id" class="check">
                <input v-model="row.candidate.tags" type="checkbox" :value="tag.label"> {{ tag.label }}
                <small v-if="row.candidate.tagConfidence?.[tag.label]" class="muted">（规则建议）</small>
              </label>
            </details>
          </fieldset>
          <p v-if="row.candidate.tags.some(tag => !availableTags.some(available => available.label === tag))" class="muted">未匹配到标准标签的建议不会入库。</p>
          <ul v-if="row.candidate.examples.length"><li v-for="(example, n) in row.candidate.examples" :key="n"><span lang="ja">{{ example.ja }}</span> {{ example.zh }}</li></ul>
          </component>
          <label v-if="row.matches.length">发现同形或同音词条，请核对词义
            <select v-model="row.mergeId">
              <option value="">另存为独立知识点</option>
              <option v-for="match in row.matches" :key="match.item.id" :value="match.item.id" :disabled="!match.mergeable">
                {{ match.mergeable ? '记为再次遇见' : '表记或词义待核对' }} · {{ match.item.expression }} {{ match.item.kana }} {{ match.item.zh || match.item.ja || '（无释义）' }}
              </option>
            </select>
          </label>
        </section>
        <button type="button" class="secondary" :disabled="busy || !rows.length" @click="preserve">保存候选草稿</button>
        <button v-if="!quick" type="submit" :disabled="busy || !rows.some(row => row.selected)">确认所选候选入库</button>
      </fieldset>
    </form>
  </template>
  <p v-if="message" class="notice" role="status">{{ message }}</p>
</template>
