<script setup lang="ts">
import { computed, ref } from 'vue'
import SpeakButton from './SpeakButton.vue'

defineProps<{ showChinese: boolean }>()
const texts = [
  { kind: '工作邮件', title: '打ち合わせの時間変更のお願い', lines: [
    ['佐藤様、いつもお世話になっております。営業部の田中です。', '佐藤先生，感谢您一直以来的关照。我是营业部的田中。'],
    ['明日の打ち合わせですが、午前中に急な出張が入ったため、開始時刻を午後二時に変更していただけないでしょうか。', '关于明天的会面，由于上午临时要出差，能否把开始时间改到下午两点？'],
    ['ご都合が合わないようでしたら、別の日程を調整いたします。直前のお願いとなり、申し訳ございません。', '如果您时间不方便，我会另行安排。很抱歉临时提出这个请求。'],
  ] },
  { kind: '会议纪要', title: '新商品の発売に向けて', lines: [
    ['本日の会議では、新商品の発売日を来月十日に決定した。店頭とオンラインで同時に販売を開始する。', '今天的会议决定新产品于下月十日上市，门店与线上同步开售。'],
    ['営業部は今週中に各店舗の注文数を取りまとめ、倉庫に連絡する。広報部は金曜日までに告知文を仕上げる。', '营业部将在本周内汇总各门店的订单数量并通知仓库。公关部将在周五前完成公告文案。'],
    ['追加の注文に対応できるかどうかは、来週の定例会で改めて確認する。', '能否接受追加订单，将在下周例会上再次确认。'],
  ] },
  { kind: '项目周报', title: '予約サイトの改善報告', lines: [
    ['今週は、予約の途中で画面を閉じてしまったお客様の声を分析しました。', '本周我们分析了在预约过程中关闭页面的顾客反馈。'],
    ['特に多かったのは、入力を終えるまで合計金額が分からず、不安だったという意見です。そこで、日付を選んだ時点で料金が表示されるようにしました。', '最多人提到，填完信息前看不到总价，让人心里没底。于是我们改成选好日期就显示费用。'],
    ['来週はスマートフォンでの使い勝手を確認した上で、変更を公開する予定です。', '下周计划先确认手机上的使用体验，再上线这次改动。'],
  ] },
  { kind: '生活随笔', title: '一駅手前で降りてみた', lines: [
    ['いつもより少し早く仕事が終わった日、運動不足が気になって、一駅手前で電車を降りてみた。', '有一天比平时稍早下班，想到自己缺乏运动，我试着提前一站下了车。'],
    ['線路沿いを歩いていると、パンの焼けるいい匂いがした。小さな店の窓に「本日のおすすめは塩パン」と書いてある。', '沿着铁轨走着走着，闻到一阵烤面包的香味。一家小店的窗户上写着“今日推荐盐面包”。'],
    ['明日の朝の分もと思って二つ買ったのに、家に着くころには袋の中は空っぽだった。', '本想连明天的早餐一起买了，结果买了两个，到家时袋子已经空了。'],
  ] },
  { kind: '社区通知', title: '断水のお知らせ', lines: [
    ['給水設備の点検に伴い、来週の水曜日、午前十時から正午まで全館で水が使えなくなります。', '因供水设备检修，下周三上午十点至中午十二点整栋楼将停水。'],
    ['飲み水やトイレ用の水は、あらかじめご用意ください。作業中は蛇口を閉めておいてください。', '请提前备好饮用水和冲厕用水。施工期间请保持水龙头关闭。'],
    ['作業終了後、水が濁っている場合は、透明になるまでしばらく水を流してからお使いください。', '施工结束后如发现水质浑浊，请先放一会儿水，等水变清再使用。'],
  ] },
  { kind: '办事指南', title: '荷物を受け取れなかったら', lines: [
    ['留守の間に荷物が届くと、郵便受けに不在票が入っていることがあります。まず、送り主と保管期限を確認しましょう。', '不在家时有包裹送达，信箱里可能会留下投递未果通知单。请先核对寄件人和保管期限。'],
    ['再配達を希望する場合は、不在票に記載されている連絡先に電話し、伝票番号と希望の時間帯を伝えます。', '如需再次配送，请拨打通知单上的联系电话，告知运单号和期望的时间段。'],
    ['期限内に受け取るのが難しい場合は、早めに配送会社に相談してください。', '如果难以在期限内收货，请尽早联系配送公司协商。'],
  ] },
]
const selected = ref(0)
const current = computed(() => texts[selected.value])
</script>

<template>
  <div class="bookshelf">
    <select class="book-picker" v-model="selected" aria-label="选择短文"><option v-for="(item, index) in texts" :key="item.title" :value="index">{{ item.kind }} · {{ item.title }}</option></select>
    <nav class="book-list" aria-label="短文目录">
      <button v-for="(item, index) in texts" :key="item.title" :aria-pressed="selected === index" @click="selected = index">
        <small>{{ item.kind }}</small><span lang="ja">{{ item.title }}</span>
      </button>
    </nav>
    <article :key="current.title" class="card essay" :aria-label="current.title">
      <span class="kicker">{{ current.kind }} · {{ selected + 1 }} / {{ texts.length }}</span>
      <h2 lang="ja">{{ current.title }}</h2>
      <div v-for="[ja, zh] in current.lines" :key="ja">
        <p lang="ja">{{ ja }} <SpeakButton :text="ja" /></p>
        <p v-if="showChinese" class="reader-zh">{{ zh }}</p>
      </div>
      <button class="ghost" @click="selected = (selected + 1) % texts.length">下一篇 · {{ texts[(selected + 1) % texts.length].kind }} →</button>
    </article>
  </div>
</template>
