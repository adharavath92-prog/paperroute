from playwright.sync_api import sync_playwright
from pathlib import Path
import os
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROME_BIN"))
    for width in [375,1280]:
        page=browser.new_page(viewport={'width':width,'height':850})
        page.goto(Path('index.html').resolve().as_uri())
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        for sample,label in [('Invoice','Invoice'),('Order','Purchase order'),('Receipt','Receipt'),('Other','Review')]:
            page.locator('#samples button',has_text=sample).click()
            assert page.inner_text('#result')==label
        assert page.is_disabled('#add')
        page.select_option('#folder','Other')
        page.click('#add')
        page.set_input_files('#file',dict(name='example.txt',mimeType='text/plain',buffer=b'Invoice 901 GST balance due'))
        page.wait_for_function("document.querySelector('#result').textContent=='Invoice'")
        page.click('#add')
        with page.expect_download() as download:
            page.click('#download')
        assert download.value.path().read_text().splitlines()==['Row,Suggested,Confirmed','1,Review,Other','2,Invoice,Invoice']
        page.fill('#doc','invoice receipt payment received')
        page.click('#run')
        assert page.is_disabled('#add')
        page.click('#clear')
        assert page.is_disabled('#download')
        print(width,'passed')
    browser.close()
