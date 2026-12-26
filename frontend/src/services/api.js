/**
 * UrbanResolve AI - API Client Service
 * Connects frontend to Express backend endpoints (/api/auth, /api/complaints)
 */

const API_BASE = '/api';

// Storage keys
const TOKEN_KEY = 'urbanresolve_token';
const USER_KEY = 'urbanresolve_user';

export const getAuthToken = () => {
  return localStorage.getItem(TOKEN_KEY);
};

export const setAuthToken = (token) => {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
};

export const getStoredUser = () => {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const setStoredUser = (user) => {
  if (user) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(USER_KEY);
  }
};

export const clearAuthSession = () => {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
};

/**
 * Perform authenticated or unauthenticated fetch to the backend
 */
async function request(endpoint, options = {}) {
  const token = getAuthToken();
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const url = `${API_BASE}${endpoint}`;

  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
    });
  } catch (netErr) {
    // If proxy failed, try direct connection to localhost:5000 as fallback
    try {
      response = await fetch(`http://localhost:5000/api${endpoint}`, {
        ...options,
        headers,
      });
    } catch {
      throw new Error('Unable to connect to the backend server. Please verify the Node.js backend is running on port 5000.');
    }
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    if (response.status === 502 && !data) {
      throw new Error(
        'Unable to reach the backend server (HTTP 502). Please verify the Node.js backend is running on port 5000.'
      );
    }
    const message = data?.message || `Request failed with status ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

/**
 * Register a new citizen user
 * @param {Object} payload { name, email, password, phone, role }
 */
export async function registerUser(payload) {
  return request('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * Verify citizen email address using 6-digit OTP
 * @param {Object} payload { email, otp }
 */
export async function verifyEmailOtp(payload) {
  return request('/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * Resend citizen email verification OTP
 * @param {Object} payload { email }
 */
export async function resendVerificationOtp(payload) {
  return request('/auth/resend-verification', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export const registerCitizen = registerUser;

/**
 * Log in a user and obtain JWT token
 * @param {Object} credentials { email, password }
 */
export async function loginUser(credentials) {
  const data = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });

  if (data?.token && data?.user) {
    setAuthToken(data.token);
    setStoredUser(data.user);
  }

  return data;
}

export const loginCitizen = loginUser;

/**
 * Fetch all complaints submitted by the authenticated citizen
 */
export async function getMyComplaints() {
  return request('/complaints', {
    method: 'GET',
  });
}

/**
 * Fetch paginated community complaints submitted by other citizens
 * Access: Private (Citizen only)
 */
export async function getCommunityComplaints(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      query.set(key, String(value).trim());
    }
  });
  const qs = query.toString();
  return request(`/complaints/community${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
}

/**
 * Fetch a specific complaint by ID
 * @param {string} id
 */
export async function getComplaintById(id) {
  return request(`/complaints/${id}`, {
    method: 'GET',
  });
}

/**
 * Create a new civic complaint (supports FormData with image file or JSON payload)
 * @param {FormData|Object} payload
 */
export async function createComplaint(payload) {
  const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;
  return request('/complaints', {
    method: 'POST',
    body: isFormData ? payload : JSON.stringify(payload),
  });
}

/**
 * Pre-submission Google Street View availability check for citizens
 */
export async function precheckStreetView(latitude, longitude) {
  return request(
    `/complaints/precheck/street-view?latitude=${encodeURIComponent(
      latitude
    )}&longitude=${encodeURIComponent(longitude)}`,
    { method: 'GET' }
  );
}

/**
 * Fetch pre-submission Street View reference image via authenticated backend proxy
 */
export async function fetchCitizenStreetViewImageUrl(latitude, longitude, previewImageProxyUrl = null) {
  const token = getAuthToken();
  const relativePath =
    typeof previewImageProxyUrl === 'string' && previewImageProxyUrl.startsWith('/api/')
      ? previewImageProxyUrl
      : `${API_BASE}/complaints/precheck/street-view/image?latitude=${encodeURIComponent(
          latitude
        )}&longitude=${encodeURIComponent(longitude)}`;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  let response;
  try {
    response = await fetch(relativePath, { method: 'GET', headers });
  } catch {
    response = await fetch(`http://localhost:5000${relativePath}`, { method: 'GET', headers });
  }
  if (!response.ok) {
    throw new Error('Street View image unavailable');
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

/**
 * Pre-submission duplicate complaint check within 100 metres
 */
export async function precheckDuplicates(payload) {
  return request('/complaints/precheck/duplicates', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * Fetch the municipal complaint queue for authorized officers
 * Access: Private (Officer only)
 */
export async function getOfficerQueue() {
  return request('/complaints/officer/queue', {
    method: 'GET',
  });
}

/**
 * Verify a complaint (Reported -> Verified) by an authorized municipal officer
 * Access: Private (Officer only)
 * @param {string} id - Complaint ObjectId
 */
export async function verifyComplaint(id, payload = {}) {
  const hasPayload =
    payload &&
    typeof payload === 'object' &&
    (typeof payload.category === 'string' || typeof payload.department === 'string');
  return request(`/complaints/${id}/verify`, {
    method: 'POST',
    ...(hasPayload ? { body: JSON.stringify(payload) } : {}),
  });
}

/**
 * Assign a verified complaint (Verified -> Assigned) to a municipal field team
 * Access: Private (Officer only)
 * @param {string} id - Complaint ObjectId
 * @param {Object} payload - { assignedTeamName: string, assignedTeamId?: string }
 */
export async function assignComplaint(id, payload) {
  return request(`/complaints/${id}/assign`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * Start work on an assigned complaint (Assigned -> In Progress)
 * Access: Private (Officer only)
 * @param {string} id - Complaint ObjectId
 */
export async function startComplaint(id) {
  return request(`/complaints/${id}/start`, {
    method: 'POST',
  });
}

/**
 * Confirm resolution of an in-progress complaint (In Progress -> Resolved)
 * Access: Private (Officer only)
 * @param {string} id - Complaint ObjectId
 * @param {Object} payload - { resolutionNote?: string, resolvedImageUrl?: string }
 */
export async function resolveComplaint(id, payload = {}) {
  return request(`/complaints/${id}/resolve`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * Withdraw an eligible own complaint (Reported or Verified -> Withdrawn)
 * Access: Private (Citizen only, owner only)
 * @param {string} id - Complaint ObjectId
 * @param {Object} payload - { reason?: string }
 */
export async function withdrawComplaint(id, payload = {}) {
  return request(`/complaints/${id}/withdraw`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * Submit feedback and rating (1-5) for a resolved own complaint
 * Access: Private (Citizen only, owner only)
 * @param {string} id - Complaint ObjectId
 * @param {Object} payload - { rating: number, comment?: string }
 */
export async function submitComplaintFeedback(id, payload) {
  return request(`/complaints/${id}/feedback`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * Fetch city-wide analytics summary and breakdowns
 * Access: Private (Admin only)
 */
export async function getAdminAnalytics() {
  return request('/admin/analytics', {
    method: 'GET',
  });
}

/**
 * Fetch paginated, filtered complaints for admin monitoring
 * Access: Private (Admin only)
 */
export async function getAdminComplaints(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      query.set(key, String(value).trim());
    }
  });
  const qs = query.toString();
  return request(`/admin/complaints${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
}

/**
 * Fetch filtered complaint markers with valid coordinates for the Admin Map
 * Access: Private (Admin only)
 */
export async function getAdminComplaintMap(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      query.set(key, String(value).trim());
    }
  });
  const qs = query.toString();
  return request(`/admin/complaints/map${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
}

export async function getAdminUsers(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      query.set(key, String(value).trim());
    }
  });
  const qs = query.toString();
  return request(`/admin/users${qs ? `?${qs}` : ''}`, { method: 'GET' });
}

export async function updateAdminUserStatus(id, isActive) {
  return request(`/admin/users/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

export async function getAdminOfficers() {
  return request('/admin/officers', { method: 'GET' });
}

export async function createAdminOfficer(payload) {
  return request('/admin/officers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminOfficer(id, payload) {
  return request(`/admin/officers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function getAdminDepartments() {
  return request('/admin/departments', { method: 'GET' });
}

export async function createAdminDepartment(payload) {
  return request('/admin/departments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminDepartment(id, payload) {
  return request(`/admin/departments/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminDepartment(id) {
  return request(`/admin/departments/${id}`, { method: 'DELETE' });
}

export async function reassignAdminComplaint(id, payload) {
  return request(`/admin/complaints/${id}/reassign`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

/**
 * Support an existing complaint as an authenticated citizen
 * Access: Private (Citizen only)
 * @param {string} id - Complaint ObjectId
 */
export async function supportComplaint(id) {
  return request(`/complaints/${id}/support`, {
    method: 'POST',
  });
}

/**
 * Check Google Street View 360° availability for a complaint
 * Access: Private (Officer only)
 * @param {string} id - Complaint ObjectId
 */
export async function checkComplaintStreetView(id) {
  return request(`/complaints/${id}/street-view`, {
    method: 'GET',
  });
}

/**
 * Fetch authenticated Street View proxy image as a Blob object URL
 * so JWT Authorization header is sent without exposing any API key.
 * @param {string} proxyPath - e.g. /api/complaints/:id/street-view/image
 */
export async function fetchOfficerStreetViewImageUrl(proxyPath) {
  const token = getAuthToken();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  let response;
  try {
    response = await fetch(proxyPath, { method: 'GET', headers });
  } catch {
    response = await fetch(`http://localhost:5000${proxyPath}`, { method: 'GET', headers });
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.message || `Unable to load Street View image (HTTP ${response.status})`);
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}


