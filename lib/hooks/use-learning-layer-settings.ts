import useSWR from "swr"
import { getLearningLayerSettings } from "@/app/actions/learning-layer-settings-actions"
import { DEFAULT_LEARNING_SETTINGS } from "@/lib/ai/learning-layer-settings"

export const LEARNING_SETTINGS_KEY = "learning-layer-settings"

export function useLearningLayerSettings() {
  const { data, isLoading, mutate } = useSWR(LEARNING_SETTINGS_KEY, () => getLearningLayerSettings(), {
    revalidateOnFocus: false,
  })

  return { settings: data ?? DEFAULT_LEARNING_SETTINGS, isLoading, mutate }
}
