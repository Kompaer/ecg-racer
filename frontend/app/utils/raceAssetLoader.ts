import { AVATAR_FACES, AVATAR_MODEL_URL } from '~/types/avatar'
import type { CarData } from '~/types/car'
import { createDefaultCourse } from '~/types/course'
import type { CourseData } from '~/types/course'
import { preloadAssets } from '~/utils/gltfCache'

/** Collects all unique GLTF model URLs required to render a course and its participating karts. */
export function collectRaceModelUrls(course: CourseData, cars: CarData[]): string[] {
  const urls = new Set<string>([AVATAR_MODEL_URL])
  for (const m of course.meshes) {
    if (m.file?.trim()) urls.add(m.file.trim())
  }
  for (const col of course.colliders) {
    if (col.type === 'mesh' && col.file?.trim()) {
      urls.add(col.file.trim())
    }
  }
  for (const c of cars) {
    for (const m of c.models) {
      if (m.file?.trim()) urls.add(m.file.trim())
    }
    for (const w of c.wheels) {
      if (w.file?.trim()) urls.add(w.file.trim())
    }
  }
  return Array.from(urls)
}

/** Fetches a course + participating karts and preloads all 3D models & character face textures. */
export async function loadAndPreloadRaceAssets(options: {
  courseId: string
  kartIds: Iterable<string>
  ensureCarLoaded: (kartId: string) => Promise<CarData>
  onProgress?: (done: number, total: number) => void
}): Promise<CourseData> {
  let course: CourseData | null = null
  try {
    const res = await $fetch<{ course: CourseData }>(`/api/courses/${options.courseId}`)
    course = res.course
  } catch {
    course = createDefaultCourse()
  }

  const uniqueKartIds = Array.from(new Set(options.kartIds))
  const loadedCars = await Promise.all(uniqueKartIds.map(id => options.ensureCarLoaded(id)))
  const modelUrls = collectRaceModelUrls(course, loadedCars)

  await preloadAssets(
    modelUrls,
    AVATAR_FACES.map(f => f.texture),
    options.onProgress
  )

  return course
}
