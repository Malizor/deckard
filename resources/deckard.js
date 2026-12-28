/* Deckard, a Web based Glade Runner
 * Copyright (C) 2013  Nicolas Delvaux <contact@nicolas-delvaux.org>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.

 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
 
var session = '';
var process_running = false;
var keep_alive_loop;
var stored_po = {};
var upload_button = document.getElementById('upload_button');
var upload_spinner = document.getElementById('upload_spinner');
var po_picker = document.getElementById('po_file')
var module_selector = document.getElementById('module_selector');
var current_ui_selector = document.getElementById('ui_selector_' + module_selector.value);

// The combobox is only a view: the selected UI is always the one of current_ui_selector
var ui_combobox = document.getElementById('ui_combobox');
var ui_combobox_list = document.getElementById('ui_combobox_list');
var ui_combobox_active = -1;  // position of the highlighted item in the list

ui_combobox.addEventListener('click', function() {
    if (!is_ui_list_open()) {
        open_ui_list('');
        ui_combobox.select();  // so that typing replaces the current name
    }
});
ui_combobox.addEventListener('input', function() {
    open_ui_list(ui_combobox.value);
});
ui_combobox.addEventListener('keydown', ui_combobox_keydown);
ui_combobox.addEventListener('blur', close_ui_list);
ui_combobox_list.addEventListener('mousedown', function(ev) {
    ev.preventDefault();  // keep the focus in the text field
});
ui_combobox_list.addEventListener('click', function(ev) {
    choose_ui(ev.target);
});

var locale_selector = document.getElementById('language_selector');
var language_count = locale_selector.length;

switch_ui_selector(); // initialize the file selector

var iframe = document.getElementById('iframe');
iframe.src = 'about:blank';

// URL parameters handling
var url_params = new URLSearchParams(window.location.search)
var param_locale = url_params.get('locale');
if (!param_locale) {
    // No locale was specified, try to preselect the browser language
    param_locale = window.navigator.userLanguage || window.navigator.language;
    // Browsers use RFC 4646 to represent locales
    param_locale = param_locale.replace('-', '_');
    if (param_locale == 'en') { // Special case
        param_locale = 'POSIX';
    }
}

for (var i = 0; i < locale_selector.length; i++) {
    if (locale_selector[i].label.indexOf(param_locale) == 0) {
        locale_selector.selectedIndex = i;
        break;
    }
}

var param_module = url_params.get('module');
var valid_param_module = false;
if (param_module) {
    // select this module (if it exists)
    for (var i = 0; i < module_selector.length; i++) {
        if (module_selector[i].label == param_module) {
            valid_param_module = true;
            module_selector.selectedIndex = i;
            switch_ui_selector();
            break;
        }
    }
}

var param_ui = url_params.get('ui');
if (param_ui) {
    // select this ui (if it exists)
    for (var i = 0; i < current_ui_selector.length; i++) {
        if (current_ui_selector[i].label == param_ui) {
            current_ui_selector.selectedIndex = i;
            break;
        }
    }
    close_ui_list();  // refresh the displayed name
}

var param_display = url_params.get('display');

var param_file = url_params.get('file');
if (param_file) {
    // A valid module must has been selected at the same time
    if (!valid_param_module) {
        alert('You must specify a valid module via the "module" parameter.');
    } else {
        // Ask the server to download this file (if supported on this instance)
        upload_po(param_file);
    }
} else if (param_display == '1') {
    // The 'display' parameter should only affect the initial loading
    param_display = '0';
    // Display the preselected view
    spawn();
}

function get_url_for_this_view() {
    var url = window.location.origin+'/?module='+module_selector.value+'&ui='+current_ui_selector.value;
    var i = locale_selector.value.indexOf('\u2003');
    if (i == -1) {
        if (locale_selector.value == param_file) {
            url += '&file='+locale_selector.value+'&display=1';  // remote PO
        } // else, this is a PO uploaded from the user. It can't be transmited via simple parameters.
          // No automatic display in this case.
    } else {
        url += '&locale='+locale_selector.value.substr(0, i)+'&display=1';
    }
    document.getElementById('url_view').textContent = url;
}

function switch_ui_selector() {
    current_ui_selector = document.getElementById('ui_selector_' + module_selector.value);
    close_ui_list();  // refresh the displayed name
    refresh_lang_list();  // if there is any custom PO for this module
}

function is_ui_list_open() {
    return ui_combobox.getAttribute('aria-expanded') == 'true';
}

function open_ui_list(filter) {
    // List the UIs of the current module that contain every word of the filter
    var words = filter.toLowerCase().split(/\s+/);
    var active = 0;
    ui_combobox_list.textContent = '';
    for (var i = 0; i < current_ui_selector.length; i++) {
        var name = current_ui_selector[i].label;
        if (!words.every(function(word) {return name.toLowerCase().indexOf(word) != -1;})) {
            continue;
        }
        var item = document.createElement('li');
        item.id = 'ui_combobox_item_' + i;
        item.setAttribute('role', 'option');
        item.setAttribute('data-index', i);
        item.textContent = name;
        if (i == current_ui_selector.selectedIndex) {
            active = ui_combobox_list.children.length;
        }
        ui_combobox_list.appendChild(item);
    }
    var found = ui_combobox_list.children.length > 0;
    if (!found) {
        var message = document.createElement('li');
        message.className = 'no_match';
        message.setAttribute('role', 'option');
        message.setAttribute('aria-disabled', 'true');
        message.textContent = 'No matching UI';
        ui_combobox_list.appendChild(message);
    }
    ui_combobox_list.style.display = 'block';
    ui_combobox.setAttribute('aria-expanded', 'true');
    ui_combobox_active = -1;
    ui_combobox.removeAttribute('aria-activedescendant');
    if (found) {
        highlight_ui(active);
    }
}

function close_ui_list() {
    // Close the list and display the name of the selected UI, dropping any unfinished input
    ui_combobox_list.style.display = 'none';
    ui_combobox_list.textContent = '';
    ui_combobox_active = -1;
    ui_combobox.setAttribute('aria-expanded', 'false');
    ui_combobox.removeAttribute('aria-activedescendant');
    ui_combobox.value = current_ui_selector.value;
}

function highlight_ui(position) {
    var items = ui_combobox_list.children;
    if (ui_combobox_active != -1) {
        items[ui_combobox_active].removeAttribute('aria-selected');
    }
    ui_combobox_active = position;
    var item = items[position];
    item.setAttribute('aria-selected', 'true');
    ui_combobox.setAttribute('aria-activedescendant', item.id);
    // Scroll the list only, scrollIntoView could also move the page
    if (item.offsetTop < ui_combobox_list.scrollTop) {
        ui_combobox_list.scrollTop = item.offsetTop;
    } else if (item.offsetTop + item.offsetHeight > ui_combobox_list.scrollTop + ui_combobox_list.clientHeight) {
        ui_combobox_list.scrollTop = item.offsetTop + item.offsetHeight - ui_combobox_list.clientHeight;
    }
}

function choose_ui(item) {
    if (item && item.hasAttribute('data-index')) {
        current_ui_selector.selectedIndex = item.getAttribute('data-index');
        close_ui_list();
    }
}

function ui_combobox_keydown(ev) {
    if (ev.isComposing) {
        return;  // this key is for the input method
    }
    if (ev.key == 'Enter') {
        ev.preventDefault();  // do not submit the form
        if (is_ui_list_open()) {
            choose_ui(ui_combobox_list.children[ui_combobox_active]);
        }
    } else if (ev.key == 'Escape') {
        close_ui_list();
    } else if (ev.key == 'ArrowDown' || ev.key == 'ArrowUp') {
        ev.preventDefault();  // do not move the text cursor
        if (!is_ui_list_open()) {
            open_ui_list('');
        } else if (ui_combobox_active != -1) {
            var count = ui_combobox_list.children.length;
            var step = ev.key == 'ArrowDown' ? 1 : count - 1;
            highlight_ui((ui_combobox_active + step) % count);
        }
    }
}

function refresh_lang_list() {
    // rebuild the language list
    locale_selector.length = language_count;
    if (stored_po[module_selector.value]) {
        for (var i = 0; i < stored_po[module_selector.value].length; i++) {
            var option = document.createElement('option');
            option.text = stored_po[module_selector.value][i];
            locale_selector.add(option);
        }
    }
}

function check_file() {
    str = po_picker.value.toUpperCase();
    if (str == '') {
    return -1
    }
    suffix = '.PO';
    if(str.indexOf(suffix, str.length - suffix.length) == -1) {
        alert('File type not allowed.\nExpected a *.po file.');
        po_picker.value = '';
    upload_button.disabled = true;
    return -1;
    }
    upload_button.disabled = false;
    return 0;
}

function xml_http_post(url, data, callback) {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.onreadystatechange = function() {
        if (xhr.readyState == 4) {
            callback(xhr);
        }
    }
    xhr.send(data);
}

function upload_po(remote_file_name) {
    var data = new FormData();
    if (remote_file_name) {
        data.append('po_name', remote_file_name);
    } else {
        data.append('po_name', po_picker.files[0].name);
        data.append('po_file', po_picker.files[0]);
    }
    data.append('po_module', module_selector.value);

    if (session != '') {
        // Attach to the current session
        data.append('session', session);
        clearInterval(keep_alive_loop);
    }

    upload_spinner.style.display = 'block';
    upload_button.disabled = true;
    po_picker.disabled = true;
    ui_combobox.disabled = true;
    module_selector.disabled = true;
    locale_selector.disabled = true;
    xml_http_post('#', data, upload_po_return);
}

function upload_po_return(req) {

    upload_spinner.style.display = 'none';
    upload_button.disabled = false;
    po_picker.disabled = false;
    ui_combobox.disabled = false;
    module_selector.disabled = false;
    locale_selector.disabled = false;

    if (req.status == 413 || req.status == 0) {
        alert('This file exceeds the maximum size.');
        abort_session();
        return;
    }

    res = JSON.parse(req.responseText);
    if (res['status'] == 'ok') {
        session = res['session'];
        stored_po = res['custom_files'];
        refresh_lang_list();
        if (stored_po[module_selector.value]) {
            locale_selector.selectedIndex = locale_selector.length - 1;  // focus the last item
        }

        keep_alive_loop = setInterval(keep_alive, 2000);
        if (param_display == '1') {
            // The 'display' parameter should only affect the initial loading
            param_display = '0';
            // Display the preselected view
            spawn();
        }
        return;

    } else if (res['status'] == 'error') {
        abort_session();
        alert(res['message']);
        return;
    }

    abort_session();
    alert('An error occured:\n\n' + req.responseText);
}

function spawn() {
    var data = 'action=spawn&module='+module_selector.value+'&file='+current_ui_selector.value;
    var i = locale_selector.value.indexOf('\u2003');
    if (i == -1) {
        data += '&lang='+locale_selector.value;  // custom PO
    } else {
        data += '&lang='+locale_selector.value.substr(0, i);
    }
    if (session != '') {
        // Attach to the current session
        data += '&session=' + session;
        clearInterval(keep_alive_loop);
    }
    xml_http_post('#', data, spawn_return);
}

function spawn_return(req) {
    res = JSON.parse(req.responseText);
    if (res['status'] == 'ok') {
        session = res['session'];
        keep_alive_loop = setInterval(keep_alive, 2000);
        function update_iframe() {
            iframe.onload = function() {
                // Allow scrolling with the mouse wheel in the iframe by hot-patching the broadwayd JS.
                // The drawback is that it blocks interactions between the mouse wheel and some GTK widgets.
                // Convenient scrolling is more important in the Deckard use case.
                iframe.contentWindow.onMouseWheel = function(ev) {return true;}
                // Inhibit the annoying alert on closing (strangely, it only seemed to affect Chromium)
                iframe.contentWindow.alert = function(msg) {};
            }
            // change the '/' before the port by a ':' if you did not configure a proxy to redirect runner ports on port 80
            iframe.src = window.location.origin+'/'+res['port']+'/';
        }
        iframe.src = 'resources/waiting.html';
        // Wait for the remote process to be fully started
        if (process_running) {
            setTimeout(update_iframe, 700);
        } else {
            // Wait a bit more if we don't replace a running process (cold start)
            setTimeout(update_iframe, 1700);
        }
        process_running = true;
        return;
    } else if (res['status'] == 'error') {
        abort_session();
        alert(res['message']);
        return;
    }

    abort_session();
    alert('An error occured:\n\n' + req.responseText);
}

function keep_alive() {
    var data = 'action=keep_alive&session='+session;
    xml_http_post('#', data, keep_alive_return);
}

function keep_alive_return(req) {
    var res = JSON.parse(req.responseText)
 
    if (res['status'] == 'ok') {
        document.getElementById('user_count').innerHTML = 'Users online: '+res['users_count'];
        return;
    } else if (res['status'] == 'error') {
        clearInterval(keep_alive_loop);
        abort_session();
        return;
    }

    alert('An error occured:\n\n' + req.responseText);
}

function abort_session() {
    session = '';
    process_running = false;
    locale_selector.length = language_count;
    document.getElementById('user_count').innerHTML = 'disconnected';
    stored_po = {};
}
