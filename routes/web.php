<?php

use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Web routes
|--------------------------------------------------------------------------
| The server only hands out the app (HTML, JS, CSS). It has no route that
| accepts or stores money data: everything a person enters stays in their
| own browser (IndexedDB). tests/Feature/AppShellTest.php enforces this by
| failing if any route accepts anything other than GET/HEAD.
*/

Route::view('/', 'app')->name('home');
