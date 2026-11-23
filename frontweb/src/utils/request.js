import axios from 'axios'
import { ElMessage } from 'element-plus'

const request = axios.create({
  baseURL: '/api/v1',
  timeout: 600000,
  headers: { 'Content-Type': 'application/json' }
})

request.interceptors.response.use(
  (response) => {
    // For blob responses, return the raw data directly without JSON unwrapping
    if (response.config?.responseType === 'blob') {
      return response.data
    }
    const res = response.data
    if (res.success !== false) {
      return res.data !== undefined ? res.data : res
    }
    return Promise.reject(new Error(res.error?.message || 'Request failed'))
  },
  (error) => {
    // Extract the real backend error message (prefer the message returned by the API over axios's generic "status code 500")
    const backendMsg = error.response?.data?.error?.message
    const msg = backendMsg || error.message || 'Network error'
    ElMessage.error(msg)
    // Write the real error message back into message so a component's catch block can read it directly via e.message
    if (backendMsg) error.message = backendMsg
    return Promise.reject(error)
  }
)

export default request
