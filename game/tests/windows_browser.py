import base64, io, pathlib, subprocess, sys, time
from PIL import Image
from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import Select, WebDriverWait

server = subprocess.Popen(['node','node_modules/vite/bin/vite.js','--config','tests/check.config.mjs','--host','127.0.0.1','--port','15728','--strictPort'])
browser = pathlib.Path(sys.argv[1])
options = webdriver.FirefoxOptions()
options.binary_location = str(browser)
options.add_argument('-headless')
options.set_preference('browser.shell.checkDefaultBrowser', False)
options.set_preference('browser.startup.page', 0)
options.set_preference('zen.welcome-screen.seen', True)
driver = None
try:
    driver = webdriver.Firefox(service=Service('driver/geckodriver.exe'), options=options)
    driver.set_window_size(1366, 900)
    js = driver.execute_script
    def find(selector):
        return driver.find_element('css selector', selector)
    def shot(label):
        img = Image.open(io.BytesIO(driver.get_screenshot_as_png())).convert('RGB')
        img.thumbnail((850,560))
        buf = io.BytesIO()
        img.save(buf, 'JPEG', quality=75)
        data = base64.b64encode(buf.getvalue()).decode()
        for i in range(0,len(data),5000):
            print('SHOT',browser.stem,label,i,data[i:i+5000],flush=True)
    print('Browser',browser,driver.capabilities['browserVersion'],js('return navigator.userAgent'))
    driver.get('http://127.0.0.1:15728/tests/browser-check.html')
    WebDriverWait(driver, 35).until(lambda d: js('return window.ready || window.failure'))
    assert js('return window.ready'), js('return window.failure')
    for slot in (9,10):
        ActionChains(driver).double_click(find('[data-slot="%d"]'%slot)).perform()
    assert js('return window.calls') == [[9],[10,2]], js('return window.calls')
    print('PASS double-click use and equip',js('return window.calls'))
    shot('items')
    for width,height in [(1366,900),(530,820)]:
        driver.set_window_size(width,height)
        for skill in (0,1):
            js('window.showPet(arguments[0])',skill)
            for member in (1,0):
                find('.sk-member:nth-child(%d)'%(member+1)).click()
                assert js('return window.panel.viewing') == ('mate' if member else 'self')
                Select(find('.merge select')).select_by_value('2')
                assert js('return window.uncovered()')
                if member == 1:
                    shot('menu%d-%d'%(width,skill))
                find('.merge button').click()
                assert js('return window.calls.at(-1)') == [0,skill,'9|9'], js('return window.calls')
            print('PASS merge',width,skill,'member switch, quantity, action')
except Exception:
    if driver:
        print('page',driver.current_url,js('return document.body?.innerText.slice(0,400)'))
        if driver.current_url.startswith('http://127.0.0.1:15728/'):
            shot('failure')
    raise
finally:
    if driver:
        driver.quit()
    server.terminate()
    server.wait()
