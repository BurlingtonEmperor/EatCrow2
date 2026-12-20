const int heaterPin = 2;       
const int inletPin  = 3;
const int outletPin = 4;
const int vacPin    = 5;       

float simTempA1_F = 72.0f;
float simTempA2_F = 71.5f;

float simTempB1_F = 72.2f;
float simTempB2_F = 71.8f;

const float ambientTempF = 72.0f;

float simPsi_P500 = 14.7f;     
float simPsi_P100 = 14.7f;

float simVac_inHg = 0.0f;
bool vacuumLineEnabled = false;
float targetVac_inHg = 28.5f;

int heaterStatus = 0;          // 0 = OFF, 1 = ON
int inletSolenoidStatus = 0;   // 0 = CLOSED/OFF, 1 = OPEN/ON
int outletSolenoidStatus = 0;  // 0 = CLOSED/OFF, 1 = OPEN/ON

bool autoControlEnabled = false; // Toggled with '*' (switch read/sim mode)
int simFaultMode = 0;            // 0 = normal, 1 = noisy, 2 = out-of-bounds test

float temp_to_set = 72.0f;
float psi_to_set  = 14.7f;

int has_gotten_sram = 0;
int has_read_desired = 0;
int is_emergency_stopped = 0;

// --- Timing ---
unsigned long previousSimMillis = 0;
const unsigned long simStepInterval = 250;   // Physics update every 250 ms

unsigned long previousReportMillis = 0;
const unsigned long reportInterval = 5000;   

// --- SRAM Measurement (AVR) ---
extern int __heap_start, *__brkval;

int getFreeRam() {
  int v;
  return (int)&v - (__brkval == 0 ? (int)&__heap_start : (int)__brkval);
}

int convertCharToInt(char& char_to_convert) {
  if (char_to_convert == 's') return 1;  // emergency stop
  if (char_to_convert == '*') return 2;  // switch read/sim mode
  if (char_to_convert == 'c') return 3;  // comm check
  if (char_to_convert == '!') return 4;  // heater on
  if (char_to_convert == '~') return 5;  // heater off
  if (char_to_convert == '@') return 6;  // inlet solenoid on
  if (char_to_convert == '#') return 7;  // inlet solenoid off
  if (char_to_convert == '$') return 8;  // outlet solenoid on
  if (char_to_convert == '%') return 9;  // outlet solenoid off
  if (char_to_convert == 'z') return 10; // requesting another sram check
  if (char_to_convert == '+') return 11; // changing temperature
  if (char_to_convert == 'o') return 11;
  if (char_to_convert == 'p') return 12; // changing pressure
  if (char_to_convert == 'k') return 12;
  if (char_to_convert == 'v') return 13; // test extension: toggle vacuum line sim
  return 0; // default
}

float clampFloat(float val, float lo, float hi) {
  if (val < lo) return lo;
  if (val > hi) return hi;
  return val;
}

float simNoise(float amplitude) {
  if (simFaultMode == 0) return 0.0f;
  long r = random(-1000, 1001);
  return (r / 1000.0f) * amplitude;
}

void stepSimulation(float dtSeconds) {
  if (autoControlEnabled && is_emergency_stopped == 0 && has_read_desired) {
    float avgTemp = 0.25f * (simTempA1_F + simTempA2_F + simTempB1_F + simTempB2_F);
    heaterStatus = (avgTemp < temp_to_set - 0.5f) ? 1 : 0;

    if (simPsi_P500 < psi_to_set - 1.0f) {
      inletSolenoidStatus = 1;
      outletSolenoidStatus = 0;
    } else if (simPsi_P500 > psi_to_set + 1.0f) {
      inletSolenoidStatus = 0;
      outletSolenoidStatus = 1;
    } else {
      inletSolenoidStatus = 0;
      outletSolenoidStatus = 0;
    }
  }

  digitalWrite(heaterPin, heaterStatus ? HIGH : LOW);
  digitalWrite(inletPin,  inletSolenoidStatus ? HIGH : LOW);
  digitalWrite(outletPin, outletSolenoidStatus ? HIGH : LOW);
  digitalWrite(vacPin,    vacuumLineEnabled ? HIGH : LOW);

  float heatRateA = heaterStatus ? 6.5f : 0.0f;
  float coolRateA = 0.08f * (simTempA1_F - ambientTempF);
  simTempA1_F += (heatRateA - coolRateA) * dtSeconds;
  simTempA2_F += ((heatRateA * 0.92f) - 0.075f * (simTempA2_F - ambientTempF)) * dtSeconds;

  float heatRateB = heaterStatus ? 4.2f : 0.0f;
  float coolRateB = 0.05f * (simTempB1_F - ambientTempF);
  simTempB1_F += (heatRateB - coolRateB) * dtSeconds;
  simTempB2_F += ((heatRateB * 0.95f) - 0.055f * (simTempB2_F - ambientTempF)) * dtSeconds;

  float dPsi = 0.0f;
  if (inletSolenoidStatus)  dPsi += 18.0f; 
  if (outletSolenoidStatus) dPsi -= 14.0f; 
  if (!inletSolenoidStatus && !outletSolenoidStatus) {
    dPsi += 0.05f * (14.7f - simPsi_P500);
  }
  simPsi_P500 = clampFloat(simPsi_P500 + dPsi * dtSeconds, 0.0f, 500.0f);
  simPsi_P100 = clampFloat(simPsi_P500 + simNoise(0.4f), 0.0f, 100.0f);

  if (vacuumLineEnabled && is_emergency_stopped == 0) {
    simVac_inHg += (targetVac_inHg - simVac_inHg) * 0.35f * dtSeconds;
  } else {
    simVac_inHg += (0.0f - simVac_inHg) * 0.45f * dtSeconds;
  }
  simVac_inHg = clampFloat(simVac_inHg, 0.0f, 29.9f);
}

void applyEmergencyStop() {
  heaterStatus = 0;
  inletSolenoidStatus = 0;
  outletSolenoidStatus = 0;
  vacuumLineEnabled = false;
  autoControlEnabled = false;

  digitalWrite(heaterPin, LOW);
  digitalWrite(inletPin, LOW);
  digitalWrite(outletPin, LOW);
  digitalWrite(vacPin, LOW);
}

void setup() {
  Serial.begin(9600);
  Serial.setTimeout(50);

  pinMode(heaterPin, OUTPUT);
  pinMode(inletPin, OUTPUT);
  pinMode(outletPin, OUTPUT);
  pinMode(vacPin, OUTPUT);

  applyEmergencyStop();
  randomSeed(analogRead(A0));

  Serial.println("SIM READY: 2x Temp sets, 1x Pressure set (P500/P100), 1x Vacuum line");
}

void loop() {
  unsigned long currentMillis = millis();

  if ((currentMillis - previousSimMillis) >= simStepInterval) {
    float dt = (currentMillis - previousSimMillis) / 1000.0f;
    previousSimMillis = currentMillis;
    stepSimulation(dt);
  }

  if (has_gotten_sram == 0) {
    has_gotten_sram = 1;
    Serial.print("FREE SRAM: ");
    Serial.println(getFreeRam());
  }

  if (Serial.available() > 0) {
    char incomingByte = Serial.read();
    if (incomingByte == '\r' || incomingByte == '\n') {
      return;
    }

    Serial.print("Incoming Signal: ");
    Serial.println(incomingByte);

    if (is_emergency_stopped == 1) {
      if (incomingByte == 's') {
        is_emergency_stopped = 0;
        Serial.println("Calling off emergency stop.");
      } else {
        Serial.println("E-STOP ACTIVE: send 's' to clear.");
      }
    } else {
      int cmd = convertCharToInt(incomingByte);
      switch (cmd) {
        case 1:
          Serial.println("Called an emergency stop.");
          applyEmergencyStop();
          is_emergency_stopped = 1;
          break;

        case 2:
          autoControlEnabled = !autoControlEnabled;
          Serial.print("SIM AUTO-CONTROL MODE: ");
          Serial.println(autoControlEnabled ? "ON" : "OFF");
          break;

        case 3:
          Serial.println("comm");
          break;

        case 4:
          heaterStatus = 1;
          Serial.println("SIM: Heater ON");
          break;

        case 5:
          heaterStatus = 0;
          Serial.println("SIM: Heater OFF");
          break;

        case 6:
          inletSolenoidStatus = 1;
          Serial.println("SIM: Inlet solenoid ON");
          break;

        case 7:
          inletSolenoidStatus = 0;
          Serial.println("SIM: Inlet solenoid OFF");
          break;

        case 8:
          outletSolenoidStatus = 1;
          Serial.println("SIM: Outlet solenoid ON");
          break;

        case 9:
          outletSolenoidStatus = 0;
          Serial.println("SIM: Outlet solenoid OFF");
          break;

        case 10:
          has_gotten_sram = 0;
          break;

        case 11: {
          float controls_value = Serial.parseFloat();
          temp_to_set = controls_value;
          has_read_desired = 1;
          Serial.print("Setting temperature target (F): ");
          Serial.println(temp_to_set);
          break;
        }

        case 12: {
          float controls_value = Serial.parseFloat();
          psi_to_set = controls_value;
          has_read_desired = 1;
          Serial.print("Setting pressure target (PSI): ");
          Serial.println(psi_to_set);
          break;
        }

        case 13:
          vacuumLineEnabled = !vacuumLineEnabled;
          Serial.print("SIM: Vacuum line ");
          Serial.println(vacuumLineEnabled ? "ENABLED" : "VENTED");
          break;

        default:
          Serial.println("Unknown/unmapped bytecode.");
          break;
      }
    }
  }

  if ((currentMillis - previousReportMillis) >= reportInterval) {
    previousReportMillis = currentMillis;

    float tA1 = simTempA1_F + simNoise(0.35f);
    float tA2 = simTempA2_F + simNoise(0.35f);
    float tB1 = simTempB1_F + simNoise(0.35f);
    float tB2 = simTempB2_F + simNoise(0.35f);

    float p500 = simPsi_P500 + simNoise(1.5f);
    float p100 = simPsi_P100 + simNoise(0.5f);
    float vac  = simVac_inHg + simNoise(0.25f);

    Serial.print("T:");
    Serial.print(tA1, 2);
    Serial.print(";TT:");
    Serial.print(tA2, 2);
    Serial.print(";T2A:");
    Serial.print(tB1, 2);
    Serial.print(";T2B:");
    Serial.print(tB2, 2);
    Serial.print(";PF:");
    Serial.print(p500, 2);
    Serial.print(";P100:");
    Serial.print(p100, 2);
    Serial.print(";VAC:");
    Serial.print(vac, 2);
    Serial.print(";TD:");
    Serial.print(temp_to_set, 2);
    Serial.print(";PD:");
    Serial.print(psi_to_set, 2);
    Serial.print("\n");

    Serial.print("H:");
    Serial.print(heaterStatus);
    Serial.print(";I:");
    Serial.print(inletSolenoidStatus);
    Serial.print(";O:");
    Serial.print(outletSolenoidStatus);
    Serial.print(";V:");
    Serial.print(vacuumLineEnabled ? 1 : 0);
    Serial.print(";ES:");
    Serial.print(is_emergency_stopped);
    Serial.print("\n");
  }
}