let editingCourseId = null;
let editingUserId = null;

document.addEventListener("DOMContentLoaded", () => {
  /* ==========================================================
     INITIALIZATION
  ========================================================== */
  loadDashboard();
  loadUsers();
  loadCourses();

  // -----------------------
  // COURSE EVENTS
  // -----------------------
  document
    .getElementById("newCourseBtn")
    .addEventListener("click", showCourseForm);

  document
    .getElementById("closeCourseModal")
    .addEventListener("click", closeCourseForm);

  document
    .getElementById("cancelCourseBtn")
    .addEventListener("click", closeCourseForm);

  document.getElementById("saveCourseBtn").addEventListener("click", () => {
    if (editingCourseId) {
      updateCourse();
    } else {
      createCourse();
    }
  });

  // -----------------------
  // USER EVENTS
  // -----------------------
  document.getElementById("addUserBtn").addEventListener("click", showUserForm);

  document
    .getElementById("closeUserModal")
    .addEventListener("click", closeUserForm);

  document
    .getElementById("cancelUserBtn")
    .addEventListener("click", closeUserForm);

  document.getElementById("saveUserBtn").addEventListener("click", createUser);

  // -----------------------
  // LOGOUT
  // -----------------------
  document.getElementById("logoutBtn").addEventListener("click", (e) => {
    e.preventDefault();
    API.logout();
  });

  // -----------------------
  // DATE
  // -----------------------
  document.getElementById("currentDate").textContent =
    new Date().toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
});

/* ==========================================================
   DASHBOARD
========================================================== */

async function loadDashboard() {
  try {
    const data = await API.request("/admin/dashboard");

    document.getElementById("totalStudents").textContent = data.students || 0;

    document.getElementById("totalInstructors").textContent =
      data.instructors || 0;

    document.getElementById("totalCourses").textContent = data.courses || 0;

    document.getElementById("activeSessions").textContent =
      data.activeSessions || 0;

    if (document.getElementById("adminFullName")) {
      document.getElementById("adminFullName").textContent =
        data.adminName || "Administrator";
    }

    if (document.getElementById("adminName")) {
      const initials = (data.adminName || "A")
        .split(" ")
        .map((x) => x[0])
        .join("")
        .substring(0, 2)
        .toUpperCase();

      document.getElementById("adminName").textContent = initials;
    }
  } catch (err) {
    console.error(err);
    alert("Unable to load dashboard.");
  }
}

/* ==========================================================
   USER MANAGEMENT
========================================================== */

async function loadUsers() {
  try {
    const result = await API.request("/admin/users");

    const tbody = document.getElementById("usersTable");

    if (!tbody) return;

    tbody.innerHTML = "";

    if (!result.users || result.users.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5">
            No users available
          </td>
        </tr>
      `;
      return;
    }

    result.users.forEach((user) => {
      tbody.innerHTML += `
        <tr>
          <td>${user.name}</td>
          <td>${user.email}</td>
          <td>
            <span class="badge">
              ${user.role}
            </span>
          </td>
          <td>
            ${
              user.is_active
                ? `<span class="badge bg-success">
                    Active
                  </span>`
                : `<span class="badge bg-danger">
                    Inactive
                  </span>`
            }
          </td>
          <td>
            <button
              class="btn btn-warning btn-sm"
              onclick="toggleUserStatus('${user.id}', ${user.is_active})">
              ${user.is_active ? "Deactivate" : "Activate"}
            </button>
            <button
              class="btn btn-primary btn-sm"
              onclick="editUser('${user.id}')">
              Edit
            </button>
          </td>
        </tr>
      `;
    });
  } catch (err) {
    console.error(err);
  }
}

/* ==========================================================
   ACTIVATE / DEACTIVATE USER
========================================================== */

async function toggleUserStatus(id, status) {
  try {
    const endpoint = status
      ? `/admin/users/${id}/deactivate`
      : `/admin/users/${id}/reactivate`;

    await API.request(endpoint, {
      method: "PATCH",
    });

    await loadUsers();
    await loadDashboard();
  } catch (err) {
    console.error(err);
    alert(err.error || "Unable to update user status.");
  }
}

/* ==========================================================
   CREATE USER MODAL
========================================================== */

function showUserForm() {
  editingUserId = null;

  document.getElementById("userModal").style.display = "flex";

  document.getElementById("userModalTitle").textContent = "Create New User";

  document.getElementById("saveUserBtn").textContent = "Create User";

  clearUserForm();
}

/* ==========================================================
   CLOSE USER MODAL
========================================================== */

function closeUserForm() {
  const modal = document.getElementById("userModal");

  if (modal) {
    modal.style.display = "none";
  }

  clearUserForm();

  editingUserId = null;
}

function clearUserForm() {
  const fields = ["userName", "userEmail", "userPassword"];

  fields.forEach((id) => {
    const el = document.getElementById(id);

    if (el) {
      el.value = "";
    }
  });

  const role = document.getElementById("userRole");

  if (role) {
    role.value = "";
  }
}

/* ==========================================================
   CREATE USER
========================================================== */

async function createUser() {
  const name = document.getElementById("userName").value.trim();

  const email = document.getElementById("userEmail").value.trim();

  const password = document.getElementById("userPassword").value;

  const role = document.getElementById("userRole").value;

  if (!name || !email || !password || !role) {
    alert("Please fill all fields.");

    return;
  }

  try {
    await API.request("/admin/users", {
      method: "POST",

      body: JSON.stringify({
        name,
        email,
        password,
        role,
      }),
    });

    alert("User created successfully.");

    closeUserForm();

    loadUsers();

    loadDashboard();
  } catch (err) {
    console.error(err);

    alert(err.error || "Unable to create user.");
  }
}
