<script setup lang="ts">
import { X } from "lucide-vue-next";
defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
</script>
<template>
  <div class="m-veil" @click.self="emit('close')">
    <div class="m-sheet" role="dialog" :aria-label="title">
      <div class="m-grip"></div>
      <div class="m-sheet-head">
        <h2>{{ title }}</h2>
        <button class="m-icon" aria-label="关闭" @click="emit('close')">
          <X />
        </button>
      </div>
      <div class="m-sheet-body"><slot /></div>
      <div v-if="$slots.footer" class="m-sheet-foot"><slot name="footer" /></div>
    </div>
  </div>
</template>
