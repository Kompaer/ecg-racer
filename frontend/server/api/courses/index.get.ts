import { listStoredCourses } from '../../utils/courseStorage'

export default defineEventHandler(async () => {
  const courses = await listStoredCourses()
  return { courses }
})
