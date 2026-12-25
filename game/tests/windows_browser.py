import base64, io, pathlib, subprocess, sys, time
from PIL import Image
from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import Select, WebDriverWait

sys.stdout.reconfigure(encoding='utf-8')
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
    driver.get('http://127.0.0.1:15728/tests/feedback_controls.html')
    WebDriverWait(driver, 35).until(lambda d: js('return window.ready || window.failure'))
    assert js('return window.ready'), js('return window.failure')
    find('.clock-hit').click()
    find('.clock-menu button:nth-child(2)').click()
    assert js('return window.calls') == ['night']
    js('window.calls=[]')
    print('PASS clock')
    for slot in (9,10):
        ActionChains(driver).double_click(find('[data-slot="%d"]'%slot)).perform()
    assert js('return window.calls') == [[9],[10,2]], js('return window.calls')
    print('PASS double-click use and equip',js('return window.calls'))
    for mode in ('buy','sell'):
        js("window.quantity(arguments[0])",mode)
        plus=find('#shop button[aria-label=增加]')
        ActionChains(driver).click_and_hold(plus).pause(1.2).release().perform()
        cnt=js('return store.cnt')
        time.sleep(.3)
        assert cnt>2 and cnt==js('return store.cnt'),cnt
        minus=find('#shop button[aria-label=减少]')
        print('minus',minus.rect)
        ActionChains(driver).move_to_element(minus).click().perform()
        assert js('return store.cnt')==cnt-1
        print('PASS quantity',mode,cnt)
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
