<script setup lang="ts">
import PianoStyles from "../../PianoStyles.vue";
import { tones } from "../../sound";
import { storeToRefs } from "pinia";
import { RotateCcw, VolumeX, Volume2 } from "lucide-vue-next";
import { useLibrary } from "../../library";
import { colors } from "../../core";
import { editorKey, need, playerKey } from "../context";
import Sheet from "../Sheet.vue";

const emit = defineEmits<{ close: [] }>();
const { score: s } = storeToRefs(useLibrary());
const { config, loading, playing, play, solo, vol, mute, reset, practice, saveTrackTones } = need(playerKey);
const { toggleBacking, switchStyle, canUndoStyle, back } = need(editorKey);
</script>
<template>
  <Sheet title="声部与音量" @close="emit('close')">
    <div v-if="s" class="m-mix">
      <div class="m-row">
        <label v-if="s.accompaniment?.length" class="m-check">
          <input v-model="config.keep" type="checkbox" />独奏时保留伴奏
        </label>
        <span class="m-grow"></span>
        <button class="m-chip" @click="reset"><RotateCcw />重置</button>
      </div>
      <div
        v-for="(v, i) in s.voices"
        :key="i"
        class="m-voice"
        :class="{ quiet: mute[i] || (solo >= 0 && solo !== i) }"
      >
        <div class="m-row">
          <i class="m-dot" :style="{ background: colors[i % 8] }"></i>
          <strong>{{ v }}</strong>
          <button class="m-chip sm" @click="toggleBacking(i)">
            {{ s.accompaniment?.includes(i) ? "伴奏" : "人声" }}
          </button>
          <span class="m-grow"></span>
          <button
            class="m-chip"
            :class="{ on: solo === i }"
            @click="
              solo = solo === i ? -1 : i;
              mute[i] = false;
            "
          >
            独奏
          </button>
          <button
            class="m-icon"
            :class="{ on: mute[i] }"
            aria-label="静音"
            @click="mute[i] = !mute[i]"
          >
            <component :is="mute[i] ? VolumeX : Volume2" />
          </button>
        </div>
        <div class="m-row">
          <input v-model.number="vol[i]" type="range" min="0" max="100" :aria-label="v + '音量'" />
          <small class="m-val">{{ vol[i] }}%</small>
        </div>
        <label class="m-field">
          <span>{{ v }} · 音轨音色</span>
          <select v-model="config.trackTones[i]" @change="saveTrackTones">
            <option value="">跟随默认{{ s.pianoTrack === i ? "（柔和钢琴）" : "" }}</option>
            <option v-for="tone in tones" :key="tone" :value="tone">{{ tone }}</option>
          </select>
        </label>
        <PianoStyles
          v-if="s.pianoTrack === i"
          v-model:reverb="config.pianoReverb"
          :current="s.pianoStyle"
          :revised="s.revised"
          :can-undo="canUndoStyle"
          :loading="loading"
          :playing="playing"
          @play="play()"
          @select="switchStyle"
          @undo="back()"
        />
        <div v-if="s.voices.length > 1" class="m-row">
          <button class="m-chip" @click="practice(i, '突出')">突出该部</button>
          <button class="m-chip" @click="practice(i, '缺声')">{{ s.voices.length - (s.accompaniment?.length ?? 0) === 1 && !s.accompaniment?.includes(i) ? "仅伴奏" : "缺部练习" }}</button>
        </div>
      </div>
    </div>
  </Sheet>
</template>
