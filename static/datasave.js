// time_values
// temp_values
// psi_values
// sram

function loadSavedGraphData () {
  if (localStorage.getItem("time_values") !== null) {
    time_values = JSON.parse(localStorage.getItem("time_values"));
  } else {
    console.log("Error: Missing time values from the last save.");
    return false;
  }

  if (localStorage.getItem("temp_values") !== null) {
    temp_values = JSON.parse(localStorage.getItem("temp_values"));
  } else {
    console.log("Error: Missing temperatue values from the last save.");
    return false;
  }

  if (localStorage.getItem("temp2_values") !== null) {
    temp2_values = JSON.parse(localStorage.getItem("temp2_values"));
  } else {
    console.log("Error: Missing secondary temperatue values from the last save.");
    return false;
  }

  if (localStorage.getItem("psi_values") !== null) {
    pressure_values = JSON.parse(localStorage.getItem("psi_values"));
  } else {
    console.log("Error: Missing pressure values from the last save.");
    return false;
  }
}