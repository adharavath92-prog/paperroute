"""Run against a local static server with Playwright, Chromium and reportlab."""
from playwright.sync_api import sync_playwright
from reportlab.pdfgen.canvas import Canvas
from io import BytesIO
import os
def file(name, data):
    return dict(name=name,mimeType='application/pdf' if name.endswith('.pdf') else 'text/plain',buffer=data)
buf=BytesIO()
c=Canvas(buf)
c.drawString(50,750,'Tax invoice #27 Balance due: INR 825.50')
c.save()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'))
    for w in (360,1280):
        page=browser.new_page(viewport={'width':w,'height':900})
        page.set_default_timeout(4500)
        errors=[]
        page.on('pageerror',lambda ex:errors.append(str(ex)))
        page.goto(os.getenv('URL','http://127.0.0.1:8095/'))
        click,fill,wait=page.click,page.fill,page.wait_for_selector
        wait('#rows button')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert page.locator('#rows button').count()==4
        click('#join')
        fill('#name','sample')
        fill('#pw','local example only')
        fill('#repeat','local example only')
        click('#login button')
        wait('#rows .empty')
        txt=file('order.txt',b'Purchase order 24 quantity delivery address')
        page.set_input_files('#files',[file('example.pdf',buf.getvalue()),txt,txt])
        wait('#feedback:has-text("duplicate")')
        print(w,page.inner_text('#feedback'),errors)
        assert page.locator('#rows button').count()==2
        click('#rows button:has-text("example.pdf")')
        assert page.input_value('#amount')=='825.5'
        assert page.input_value('#folder')=='Invoice'
        fill('#notes','=Example')
        click('#submit')
        wait('#stats:has-text("825.5")')
        fill('#q','example')
        with page.expect_download() as download:
            click('#csv')
        data=download.value.path().read_text()
        assert "'=Example" in data and 'order.txt' not in data and 'Balance due' not in data
        assert 'example.pdf' not in page.evaluate('JSON.stringify(localStorage)')
        click('#auth')
        assert 'example.pdf' not in page.inner_text('body')
        click('#auth')
        fill('#name','sample')
        fill('#pw','incorrect password')
        click('#login button')
        wait('#err:has-text("Cannot unlock")')
        fill('#pw','local example only')
        click('#login button')
        wait('#rows button:has-text("example.pdf")')
        click('#new')
        fill('#filename','note')
        fill('#text','Please review this tomorrow')
        click('#submit')
        wait('#err:has-text("Choose a folder")')
        click('#later')
        wait('#rows button:has-text("note")')
        assert not errors,errors
        print(w,'passed')
    browser.close()
