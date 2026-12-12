<template>
  <a class="skip" href="#main-content" @click.prevent="focusMain">跳到主要内容</a>
  <header class="site-header">
    <div class="frame topbar">
      <RouterLink class="brand" to="/">
        <span class="brand-mark" aria-hidden="true">言</span>
        Kotoba OS
      </RouterLink>
      <nav aria-label="主导航">
        <RouterLink to="/">首页</RouterLink>
        <RouterLink to="/inbox">收件箱</RouterLink>
        <RouterLink to="/library">知识库</RouterLink>
        <RouterLink to="/scenes">场景</RouterLink>
        <RouterLink to="/study">学习</RouterLink>
        <RouterLink to="/analytics">统计</RouterLink>
        <RouterLink to="/backup">备份</RouterLink>
      </nav>
    </div>
  </header>
  <main id="main-content" class="frame" tabindex="-1"><RouterView /></main>
</template>

<script setup lang="ts">
function focusMain() {
  document.getElementById('main-content')?.focus()
}
</script>
