<?php

declare(strict_types=1);

use Acme\Loyalty\GrantPoints;
use Acme\Notifications\SendOrderConfirmation;

return [
    'orders.placed' => [
        SendOrderConfirmation::class,
        GrantPoints::class,
    ],
];
