async function loadDashboard() {
  try {
    const user = JSON.parse(localStorage.getItem("user"));
    const token = localStorage.getItem("token");

    if (!user || !token) {
      window.location.href = "/index.html";
      return;
    }

    document.getElementById("username").innerText = user.name;

    switch (user.role) {
      case "admin":
        loadAdminDashboard();
        break;

      case "instructor":
        loadInstructorDashboard();
        break;

      case "student":
        loadStudentDashboard();
        break;
    }
  } catch (err) {
    console.error(err);
  }
}

loadDashboard();

// ==========================
// ADMIN DASHBOARD
// ==========================

async function loadAdminDashboard() {
  try {
    const users = await API.request("/admin/users");

    let students = 0;
    let instructors = 0;
    let admins = 0;

    users.users.forEach((user) => {
      if (user.role === "student") students++;

      if (user.role === "instructor") instructors++;

      if (user.role === "admin") admins++;
    });

    document.getElementById("totalStudents").innerText = students;

    document.getElementById("totalInstructors").innerText = instructors;

    const courses = await API.request("/admin/courses");

    document.getElementById("totalCourses").innerText =
      courses.pagination.total;

    // Placeholder until sessions API

    document.getElementById("activeSessions").innerText = "--";

    document.getElementById("dbStatus").innerText = "Online";

    document.getElementById("redisStatus").innerText = "Online";
  } catch (err) {
    console.error(err);
  }
}

// ==========================
// INSTRUCTOR DASHBOARD
// ==========================

async function loadInstructorDashboard() {
  try {
    const courses = await API.request("/courses");

    document.getElementById("totalCourses").innerText = courses.courses.length;

    document.getElementById("totalStudents").innerText = "--";

    document.getElementById("totalInstructors").innerText = "--";

    document.getElementById("activeSessions").innerText = "--";

    document.getElementById("dbStatus").innerText = "Online";

    document.getElementById("redisStatus").innerText = "Online";
  } catch (err) {
    console.error(err);
  }
}

// ==========================
// STUDENT DASHBOARD
// ==========================

function loadStudentDashboard() {
  document.getElementById("totalStudents").innerText = "--";

  document.getElementById("totalInstructors").innerText = "--";

  document.getElementById("totalCourses").innerText = "--";

  document.getElementById("activeSessions").innerText = "Ready";

  document.getElementById("dbStatus").innerText = "Online";

  document.getElementById("redisStatus").innerText = "Online";
}
