from flask import Flask, render_template, request, jsonify;
from threading import Timer;
from Arduino import Arduino;

from croweat import *;

import webbrowser;
import time;
import os;
import tempfile;
import requests;
import sys;
import signal;

import serial.tools.list_ports;
import serial;

from PyQt6.QtCore import QUrl, Qt
from PyQt6.QtWidgets import QApplication, QMainWindow
from PyQt6.QtWebEngineCore import QWebEngineProfile
from PyQt6.QtWebEngineWidgets import QWebEngineView

import autoclave_board_macros
import autoclave_broadcaster

meteostat_status = 0
try:
  from meteostat import Point, Daily;
except ImportError as err:
  print("FAILED TO IMPORT METEOSTAT!")
  meteostat_status = 1

from datetime import datetime;
from geo_city_locator import get_nearest_city;
from subprocess import Popen, CREATE_NEW_CONSOLE;
from nava import play, stop;

import pandas as pd;
import asyncio;
import json;

import send_file_to_arduino;

current_autoclave_temp = 0
current_autoclave_pressure = 0
autoclave_time = 0
current_vendor_id = ""
current_baud_rate = 9600
current_board_port = "COM3"
arduino_board = ""

reading_graph_data = None

URL = "http://127.0.0.1:5000"
app = Flask(__name__)
# board = "";

sound_dir = os.path.dirname(os.path.abspath(__file__) + "\\alarms")

class MiniBrowser(QMainWindow):
  def __init__(self, url):
    super().__init__()
        
    self.setWindowTitle("EatCrow2")
    self.resize(1280, 720)  
        
    self.browser = QWebEngineView()
    self.browser.setUrl(QUrl(url))
        
    self.browser.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
        
    self.setCentralWidget(self.browser)

temp_file_path = os.path.join(tempfile.gettempdir(), 'os_output.txt')
def clean_exit_file():
  try:
    os.remove(temp_file_path)
  except OSError:
    pass

def alternate_board_find(vendor_id):
  arduino_port = None
  ports = serial.tools.list_ports.comports()

  for port in ports:
    if port.vid == vendor_id:
      arduino_port = port.device
      break
    elif 'Arduino' in port.description:
      arduino_port = port.device
      break
    
  if not arduino_port:
    return None
    
  return arduino_port

def get_coord_from_ip():
  try:
    response_coord_ip = requests.get("https://ipinfo.io")
    coord_data = response_coord_ip.json()
    coord_loc = coord_data.get("loc").split(",")
    coord_lat = float(coord_loc[0])
    coord_long = float(coord_loc[1])

    return coord_lat, coord_long
  except Exception as e:
    print("Error: " + str(e))
    return e

def get_temp():
  if (meteostat_status == 1):
    return "endpoint_error"
  current_temp_time = datetime.now()
  current_offset_temp_time = current_temp_time - pd.DateOffset(days = 1)

  get_lat_long = get_coord_from_ip()
  if ("Error" in str(get_lat_long) or "error" in str(get_lat_long)):
    return "endpoint_error"

  current_location = Point(get_lat_long[0], get_lat_long[1])

  loc_temp_data = Daily(current_location, current_offset_temp_time, current_temp_time)
  loc_temp_data = loc_temp_data.fetch()

  if (not loc_temp_data.empty):
    get_avg_temp = loc_temp_data["tavg"].iloc[-1]
    return str(get_avg_temp)
  else:
    return "loc_error"

def get_city():
  get_lat_long = get_coord_from_ip()
  nearest_city = get_nearest_city(get_lat_long[0], get_lat_long[1])

  return nearest_city

def get_weather(city: str):
  url = f"https://wttr.in/{city}?format=3"
  response = requests.get(url)
  return response.text.strip()

def connect_to_board_for_command():
  global arduino_board
  current_board_port = ""
  
  try:
    current_board_port = alternate_board_find(current_vendor_id)
    if (current_board_port == None):
      return "no_board" 
  except:
    return "board_error"
  try:
    arduino_board = serial.Serial(port=current_board_port, baudrate=current_baud_rate, timeout=1)
  except:
    return "board_error"

def connect_to_board_precheck(my_port, my_rate):
  global arduino_board

  if (arduino_board == "" or not arduino_board.is_open):
    arduino_board = serial.Serial(port=str(my_port), baudrate=int(my_rate), timeout=1)
    time.sleep(2)
  return arduino_board

# async def get_weather() -> None:
#   async with python_weather.Client(unit=python_weather.IMPERIAL) as client

check_for_decoded = False

@app.route('/')
def index():
  return render_template("index.html")

@app.route('/fancy_graph')
def fancy_graph():
  return render_template("fancygraph.html")

@app.route('/boards')
def boards():
  """
  command = "arduino-cli board list";
  result = subprocess.check_output(command, shell=True, text=True);
  """; # for some reason permissions with this command are wonky

  command = f"arduino-cli board list > {temp_file_path} 2>&1"
  exit_status = os.system(command)

  if exit_status == 1:
    try:
      with open(temp_file_path, 'r') as f:
        output = f.read()
        clean_exit_file()
        return output
    except FileNotFoundError:
      clean_exit_file()
      return "file_not_found"
  else:
    clean_exit_file()
    return str(exit_status)

@app.route('/find_board')
def find_board():
  global board

  # checkWhichPlatform();
  
  try:
    board = Arduino("115200", port=COM_PORT)
  except ValueError as e:
    # print(e);
    if ("Could not find port" in str(e)):
      return "port_not_found"
    else:
      return "not_found"

@app.route('/afind_board', methods=['POST'])
def afind_board():
  afind_board_data = request.get_json()
  custom_vendor_id = afind_board_data.get("vendor_id")
  
  return str(alternate_board_find(custom_vendor_id))

@app.route('/get_tempat')
def get_tempat():
  return get_temp()

@app.route('/get_coord')
def get_coord():
  return str(get_coord_from_ip())

@app.route('/open_eatcrow')
def open_eatcrow():
  p = subprocess.Popen(['EATCROW.bat'], creationflags=subprocess.CREATE_NEW_CONSOLE)
  stdout, stderr = p.communicate()
  return "opened"

@app.route('/send_signal_to_board', methods=['POST'])
def send_signal_to_board():
  signal_to_send = request.get_json()
  final_signal_to_send = signal_to_send.get("signal_num")

  curr_port = signal_to_send.get("board_porter")
  curr_rate = signal_to_send.get("baud_rater")

  # arduino_board_alpha = serial.Serial(port=current_board_port, baudrate=current_baud_rate, timeout=1)
  board = connect_to_board_precheck(curr_port, curr_rate)

  board.write(final_signal_to_send.encode('utf-8'))
  return "sent"

@app.route('/read_signal_from_board', methods=['POST'])
def read_signal_from_board():
  signal_to_send = request.get_json()
  curr_port = signal_to_send.get("board_porter")
  curr_rate = signal_to_send.get("baud_rater")

  # arduino_board_alpha = serial.Serial(port=current_board_port, baudrate=current_baud_rate, timeout=1)
  try:
    board = connect_to_board_precheck(curr_port, curr_rate)

    if (board.in_waiting > 0):
      try:
        raw_data = board.readline()
        data = raw_data.decode('utf-8').strip()
        
        if (data):
          if (str(data) == "TEMP CEILING"):
            # print("temp")
            play(sound_dir + "\\temp.wav", async_mode=True)
          return data
      except Exception as e:
        return ("Encountered an error: " + e)
    else:
      return "nothing"
  except:
    return "nothing"
  
  return "Newline. Ignore."

@app.route('/send_string_to_board', methods=['POST'])
def send_string_to_board():
  signal_to_send = request.get_json()
  curr_port = signal_to_send.get("board_porter")
  curr_rate = signal_to_send.get("baud_rater")

  message_string = signal_to_send.get("message")
  
  board = connect_to_board_precheck(curr_port, curr_rate)
  board.write(message_string.encode('utf-8'))

  return "sent"

@app.route('/create_log_auto', methods=['POST'])
def create_log_auto():
  signal_to_read = request.get_json()
  log_data_au = signal_to_read.get("log_data")
    
  lines = log_data_au
    
  timestamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
  filename = f"autoclave_log_{timestamp}.txt"
  foldername = "logs"

  os.makedirs(foldername, exist_ok=True)
  file_path = os.path.join(foldername, filename)

  try:
    with open(file_path, "w") as f:
      for line in lines:
        f.write(line + "\n")
      return "Created log as " + file_path
  except Exception as err:
    return f"File Error: {str(err)}"

@app.route('/create_macro', methods=['POST'])
def create_macro():
  signal_to_read = request.get_json()

  macro_name = signal_to_read.get("macro_name")
  macro_content = signal_to_read.get("macro_content")

  try:
    with open(str(os.path.dirname(os.path.realpath(__file__))) + "/macros/macros.txt", "w") as f:
      f.write(macro_content)
      # for line in macro_content:
      #   f.write(line + "\n")
      return "Created macro as " + str(macro_name)
  except Exception as err:
    return "File error: " + str(err)

@app.route('/create_bmacro', methods=['POST'])
def create_bmacro():
  signal_to_read = request.get_json()

  macro_name = signal_to_read.get("macro_name")
  macro_content = signal_to_read.get("macro_content")

  bmacro_fpath = autoclave_board_macros.find_flash_drives("eatcrow2_board_macros.txt")
  if (str(bmacro_fpath) == "no_file"):
    return "File error: No board macro file found"
  clean_path = str(bmacro_fpath).replace("\\", "/")

  try:
    with open(clean_path, "w") as f:
      f.write(macro_content)
      # for line in macro_content:
      #   f.write(line + "\n")
      return "Created board macro as " + str(macro_name)
  except Exception as err:
    return "File error: " + str(err)

@app.route('/get_macro')
def get_macro():
  try:
    with open(str(os.path.dirname(os.path.realpath(__file__))) + "/macros/macros.txt", "r") as f:
      content = f.read()
    return content
  except Exception as err:
    return "File error: " + str(err)

@app.route('/get_bmacro')
def get_bmacro():
  bmacro_fpath = autoclave_board_macros.find_flash_drives("eatcrow2_board_macros.txt")
  if (str(bmacro_fpath) == "no_file"):
    return "File error: No board macro file found"
  clean_path = str(bmacro_fpath).replace("\\", "/")
  try:
    with open(clean_path, "r") as f:
      content = f.read()
    return content
  except Exception as err:
    return "File error: " + str(err)

@app.route('/exit_system')
def exit_system():
  func = request.environ.get('werkzeug.server.shutdown')
  if func is None:
    os.kill(os.getpid(), signal.SIGINT)
  func()

@app.route('/restart_server')
def restart_server():
  os.execv(sys.executable, ['python'] + sys.argv)

@app.route('/hard_reboot')
def hard_reboot():
  p = subprocess.Popen(['HARD_REBOOT.bat'], creationflags=subprocess.CREATE_NEW_CONSOLE)
  stdout, stderr = p.communicate()

  func = request.environ.get('werkzeug.server.shutdown')
  if func is None:
    os.kill(os.getpid(), signal.SIGINT)
  func()

@app.route('/reboot_port', methods=['POST'])
def reboot_port():
  signal_to_read = request.get_json()
  port_name = signal_to_read.get("port_name")

  try:
    ser = serial.Serial(port_name, 115200)
    ser.setDTR(False)
    ser.setRTS(False)
    time.sleep(0.1)
    ser.setDTR(True)
    ser.setRTS(True)
    ser.close()
    return "reset"
  except serial.SerialException as e:
    return "error"

@app.route('/update_files')
def update_files():
  subprocess.run([os.getcwd() + "\\file_updater\\file_updater.exe"], creationflags=subprocess.CREATE_NEW_CONSOLE)
  return "Running file_updater.exe"

@app.route('/run_decoder')
def run_decoder():
  subprocess.run([os.getcwd() + "\\macros\\starforge_decipher.exe"], cwd=(str(os.getcwd()) + "\\macros"), creationflags=subprocess.CREATE_NEW_CONSOLE)
  return "Running starforge_decipher.exe"

@app.route('/get_decoded')
def get_decoded():
  # last_mtime = os.path.getmtime("translated.txt")
  # while True:
  #   current_mtime = os.path.getmtime("translated.txt")
  #   if current_mtime != last_mtime:
  #     last_mtime = current_mtime
  #     return "OK!"
  #   time.sleep(1)
  try:
    with open(str(os.path.dirname(os.path.realpath(__file__))) + "/static/translated.txt", "r") as f:
      content = f.read()
    return content
  except Exception as err:
    return "File error: " + str(err)

@app.route('/input_decoder', methods=['POST'])
def input_decoder():
  signal_to_read = request.get_json()
  macro_content = signal_to_read.get("macro_content")

  try:
    with open(str(os.path.dirname(os.path.realpath(__file__))) + "/macros/decipher.txt", "w") as f:
      f.write(macro_content)
      return "Deciphering... "
  except Exception as err:
    return "File error: " + str(err)

@app.route('/input_bytecoder', methods=['POST'])
def input_bytecoder():
  signal_to_read = request.get_json()
  macro_content = signal_to_read.get("macro_content")

  try:
    with open(str(os.path.dirname(os.path.realpath(__file__))) + "/controllers/to_convert.txt", "w") as f:
      f.write(macro_content)
    time.sleep(2)
    subprocess.run([os.getcwd() + "\\controllers\\bytecode_converter.exe"], cwd=(str(os.getcwd()) + "\\controllers"), creationflags=subprocess.CREATE_NEW_CONSOLE)
    time.sleep(3)
    try:
      with open(str(os.path.dirname(os.path.realpath(__file__))) + "/controllers/bytecode_output.txt", "r") as f:
        condensed = "".join(f.read().split())
      return condensed
    except Exception as err:
      return "File error: " + str(err)
  except Exception as err:
    return "File error: " + str(err)

@app.route('/weather_warning')
def weather_warning():
  return get_weather(str(get_city()))

@app.route('/board_macro_get', methods=['POST'])
def board_macro_get():
  signal_to_read = request.get_json()
  board_macro_filename = signal_to_read.get("board_macro_filename_r")

  find_flash_bm = autoclave_board_macros.find_flash_drives(str(board_macro_filename))
  if (find_flash_bm == "no_file"):
    return "No board macro file found in any flash drive."
  else:
    return find_flash_bm

@app.route('/read_file_bm', methods=['POST'])
def read_file_bm():
  signal_to_read = request.get_json()
  filepath_signal = signal_to_read.get("filepath")

  clean_path = str(filepath_signal).replace("\\", "/")

  with open(clean_path, "r", encoding="utf-8") as file:
    content = file.read()
    return content

@app.route('/upload_graph_data', methods=['POST'])
def upload_graph_data():
  global reading_graph_data

  signal_to_read = request.get_json()
  reading_graph_data_signal = signal_to_read.get("reading_graph_data")
  reading_graph_data = reading_graph_data_signal

  return "Data uploaded for advanced graph usage."

@app.route('/read_graph_data')
def read_graph_data():
  global reading_graph_data
  return jsonify({"reading_graph_data": reading_graph_data})

def open_browser():
  checkWhichPlatform()
  webbrowser.open_new(URL)

def begin_window():
  l_app = QApplication(sys.argv)

  window = MiniBrowser(URL)
  window.show()

  sys.exit(l_app.exec())

if __name__ == '__main__':
  Timer(1, begin_window).start()
    
  app.run(port=5000, debug=True, use_reloader=False)