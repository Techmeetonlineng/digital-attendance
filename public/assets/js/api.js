const API_URL = "http://localhost:3000";

let token = localStorage.getItem("token");

const API = {
  setToken(jwt) {
    token = jwt;

    localStorage.setItem("token", jwt);
  },

  logout() {
    localStorage.removeItem("token");

    window.location.href = "/";
  },

  async request(endpoint, options = {}) {
    options.headers = options.headers || {};

    options.headers["Content-Type"] = "application/json";

    if (token) {
      options.headers["Authorization"] = `Bearer ${token}`;
    }

    const response = await fetch(API_URL + endpoint, options);

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw data;
    }

    return data;
  },
};
