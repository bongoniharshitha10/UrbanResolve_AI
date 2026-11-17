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
  const headers = {
    'Content-Type': 'application/json',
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
    const message = data?.message || `Request failed with status ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

/**
 * Register a new user (citizen or officer)
 * @param {Object} payload { name, email, password, phone, role }
 */
export async function registerUser(payload) {
  return request('/auth/register', {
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
 * Fetch a specific complaint by ID
 * @param {string} id
 */
export async function getComplaintById(id) {
  return request(`/complaints/${id}`, {
    method: 'GET',
  });
}

/**
 * Create a new civic complaint
 * @param {Object} payload { description, location: { type: 'Point', coordinates: [lng, lat] }, category?, severity?, imageUrl? }
 */
export async function createComplaint(payload) {
  return request('/complaints', {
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
export async function verifyComplaint(id) {
  return request(`/complaints/${id}/verify`, {
    method: 'POST',
  });
}

/**
 * Assign a verified complaint (Verified -> Assigned) to a field staff member
 * Access: Private (Officer only)
 * @param {string} id - Complaint ObjectId
 * @param {string} assignedTo - Target field staff User ObjectId
 */
export async function assignComplaint(id, assignedTo) {
  return request(`/complaints/${id}/assign`, {
    method: 'POST',
    body: JSON.stringify({ assignedTo }),
  });
}

/**
 * Retrieve eligible field staff members for assignment
 * Access: Private (Officer only)
 */
export async function getFieldStaffList() {
  return request('/complaints/officer/field-staff', {
    method: 'GET',
  });
}

/**
 * Fetch complaints assigned to the authenticated field staff member
 * Access: Private (Field Staff only)
 */
export async function getFieldStaffQueue() {
  return request('/complaints/field-staff/queue', {
    method: 'GET',
  });
}

/**
 * Start work on an assigned complaint (Assigned -> In Progress)
 * Access: Private (Field Staff only)
 * @param {string} id - Complaint ObjectId
 */
export async function startComplaint(id) {
  return request(`/complaints/${id}/start`, {
    method: 'POST',
  });
}

/**
 * Resolve an in-progress complaint (In Progress -> Resolved)
 * Access: Private (Field Staff only)
 * @param {string} id - Complaint ObjectId
 * @param {Object} payload - { resolutionNote?: string, resolvedImageUrl?: string }
 */
export async function resolveComplaint(id, payload = {}) {
  return request(`/complaints/${id}/resolve`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}


